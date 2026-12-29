'use server'

import { decodeDescription, encodeDescription, validateDescriptionBlocks } from '@/lib/product-description-blocks'

import { unstable_cache } from 'next/cache'
import { refreshTag } from '@/lib/revalidate'
import { toClientProduct, toClientProducts } from '@/lib/product-image-url'
import { uploadDataUriToR2 } from '@/lib/r2'
import { asVertical } from '@/constants'
import { DIGITAL_KINDS, ctaAllowed, normalizeDigitalCta, normalizeDigitalKind } from '@/lib/digital-cta'
import type { BusinessVertical } from '@/types'
import { db } from '@/db'
import { products, profiles, stores, storeStaff, categories, productCategories } from '@/db/schema'
import { lightweightProductFields } from '@/db/lightweight-product'
import { sanitizeDigitalLinks } from '@/lib/digital-links'
import { sanitizeDigitalQuestions } from '@/lib/digital-questions'
import { sanitizeDigitalVariants } from '@/lib/digital-variants'
import { digitalFields } from '@/lib/digital-cta'
import { eq, and, sql, inArray, desc } from 'drizzle-orm'
import { createClient } from '@/utils/supabase/server'
import { normalizeOptions, normalizeVariants, buildVariantMatrix, sanitizeOptions, sanitizeVariants, sanitizeStringArray, sanitizeWholesaleTiers, MAX_VARIANT_OPTIONS, MAX_VALUES_PER_OPTION, MAX_VARIANTS, type ProductVariantDef } from '@/utils/variants'
import { normalizeWholesaleTiersForSave } from '@/utils/wholesale'
import { syncProductVariants, resyncVariantsFromJson } from '@/db/variants'
import {
  MAX_BULK_PRODUCTS,
  applyPriceOperation,
  applyStockOperation,
  sanitizeBulkPatch,
  validateBulkPatch,
  type BulkProductPatch,
  type BulkProductUpdate,
  type BulkUpdateResult,
} from '@/utils/bulk-product-edit'
import type { ProductImportItem } from '@/utils/product-import-export'

type ProductInput = {
  id?: string;
  name?: string;
  price?: string | number;
  originalPrice?: string | number;
  original_price?: string | number;
  category?: string;
  image?: string | null;
  images?: string[];
  unit?: string;
  deliveryTime?: string;
  preparationTime?: string;
  stock?: number;
  lowStockThreshold?: number;
  barcode?: string;
  mainCategory?: string;
  main_category?: string;
  description?: string | null;
  isOnline?: boolean;
  wholesalePrice?: string | number;
  wholesaleMinQty?: number;
  wholesaleTiers?: Array<{ minQty: number; price: number; unitPrice?: number }>;
  businessType?: string;
  options?: unknown;
  variants?: unknown;
  /** Métadonnées vendues avec le fichier : licence, version, quota. */
  digitalLicense?: string | null;
  digitalVersion?: string | null;
  digitalMaxDownloads?: number | string | null;
  /** V2 : nature de l'offre et verbe affiché. */
  digitalKind?: string | null;
  digitalCta?: string | null;
  digitalMinPrice?: string | number | null;
  digitalReleaseAt?: string | null;
  digitalDepositPct?: number | string | null;
  digitalCapacity?: number | string | null;
  digitalJoinUrl?: string | null;
  /** Contenu payant livré en liens : `{ label, url }[]`. */
  digitalLinks?: unknown;
  /** Questions posées à l'acheteur : `{ label, required }[]` (0 à 3). */
  digitalQuestions?: unknown;
  /** Appareils autorisés par clé de licence. */
  digitalMaxActivations?: number | string | null;
  /** Variantes de contenu : `{ id, label, price, fileKey, fileName, fileSize }[]`. */
  digitalVariants?: unknown;
  /** Fichier déposé : jamais écrit par ce formulaire, sauf pour le vider. */
  digitalFileKey?: string | null;
  digitalFileName?: string | null;
  digitalFileSize?: number | null;
  digitalFileType?: string | null;
};

/**
 * Un produit n'est modifiable que par le propriétaire de la boutique ou par un
 * membre de son équipe. Sans ce contrôle, n'importe quel vendeur authentifié
 * pouvait altérer ou supprimer les produits d'un concurrent.
 */
async function requireStoreAccess(storeId: string): Promise<{ ok: true; userId: string; isSuperAdmin?: boolean } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'Non authentifié' };
  if (!storeId) return { ok: false, error: 'Boutique inconnue' };

  const [profile] = await db
    .select({ isSuperAdmin: profiles.isSuperAdmin })
    .from(profiles)
    .where(eq(profiles.id, user.id))
    .limit(1);

  if (profile?.isSuperAdmin) {
    return { ok: true, userId: user.id, isSuperAdmin: true };
  }

  const [owned] = await db
    .select({ id: stores.id })
    .from(stores)
    .where(and(eq(stores.id, storeId), eq(stores.userId, user.id)))
    .limit(1);
  if (owned) return { ok: true, userId: user.id };

  const [staff] = await db
    .select({ id: storeStaff.id })
    .from(storeStaff)
    .where(and(eq(storeStaff.storeId, storeId), eq(storeStaff.userId, user.id)))
    .limit(1);
  if (staff) return { ok: true, userId: user.id };

  return { ok: false, error: "Vous n'avez pas accès à cette boutique" };
}

export async function saveProductAction(product: ProductInput, storeId: string) {
  // Validate inputs
  if (!storeId || typeof storeId !== 'string') {
    return { success: false, error: 'Invalid store ID' };
  }
  if (!product || typeof product !== 'object') {
    return { success: false, error: 'Invalid product data' };
  }

  try {
    const access = await requireStoreAccess(storeId);
    if (!access.ok) return { success: false, error: access.error };

    // La verticale est une propriété de la BOUTIQUE, jamais du produit : on la
    // relit en base et on l'impose. Sans cela, un vendeur pouvait créer des
    // produits « shopping » dans une boutique resto (et l'inverse), et le
    // catalogue public affichait alors des plats dans un shop et des produits
    // dans un resto.
    const [storeRow] = await db
      .select({ businessType: stores.businessType })
      .from(stores)
      .where(eq(stores.id, storeId))
      .limit(1);
    const storeVertical = asVertical(storeRow?.businessType);
    /**
     * Boutique numérique : un fichier est toujours publié (il n'a pas de
     * caisse), le téléchargement est immédiat après paiement, et il n'existe
     * pas de déclinaisons. On l'impose ici : la règle ne doit pas dépendre de
     * l'écran qui appelle (web, application mobile, API).
     */
    const isDigitalStore = storeVertical === 'digital';

    // 1. Check Limits for NEW products
    if (!product.id) {
      const [profile] = await db.select().from(profiles).where(eq(profiles.id, access.userId)).limit(1);
      const [{ count: productsCount }] = await db
        .select({ count: sql<number>`count(*)` })
        .from(products)
        .where(eq(products.storeId, storeId));

      const tier = profile?.subscriptionTier;
      const limit = tier === 'STARTER' ? 50 : tier === 'PRO' ? 500 : tier === 'ENTERPRISE' ? 999999 : 50;

      if (Number(productsCount) >= limit) {
        return { success: false, error: `Limite de ${limit} produits atteinte pour votre abonnement ${tier}.` };
      }
    }

    const name = String(product.name || '').trim();
    if (!name) return { success: false, error: 'Le nom du produit est obligatoire.' };
    if (name.length > 140) return { success: false, error: 'Le nom ne doit pas dépasser 140 caractères.' };

    const price = Number(product.price);
    /*
     * Un fichier peut être offert : 0 est un prix légitime pour la boutique
     * numérique (lead magnet, démo, mise à jour offerte). Partout ailleurs le
     * prix reste strictement positif — sinon une caisse vendrait à perte.
     */
    if (!Number.isFinite(price) || price < 0 || (!isDigitalStore && price <= 0)) {
      return {
        success: false,
        error: isDigitalStore
          ? 'Le prix ne peut pas être négatif.'
          : 'Le prix doit être strictement supérieur à 0.',
      };
    }

    if (Number(product.stock) < 0) return { success: false, error: 'Le stock ne peut pas être négatif.' };

    // La catégorie doit appartenir à la verticale de la boutique : sans ce
    // contrôle, un produit de resto pouvait être rangé dans une catégorie de
    // commerce et apparaître dans les sections d'un shop.
    const wantedCategories = [product.mainCategory, product.main_category, product.category]
      .map((c) => String(c || '').trim())
      .filter(Boolean);
    if (wantedCategories.length > 0) {
      const rows = await db
        .select({ name: productCategories.name, businessType: productCategories.businessType })
        .from(productCategories)
        .where(inArray(productCategories.name, [...new Set(wantedCategories)]));
      for (const row of rows) {
        if (asVertical(row.businessType) !== storeVertical) {
          return {
            success: false,
            error:
              storeVertical === 'food'
                ? `La catégorie « ${row.name} » n'appartient pas à la restauration.`
                : `La catégorie « ${row.name} » n'appartient pas au commerce.`,
          };
        }
      }
    }

    // --- Variantes : cohérence serveur, sans jamais écraser la saisie ---
    const warnings: string[] = [];
    const options = isDigitalStore ? [] : normalizeOptions(product.options);
    const rawVariants = isDigitalStore || !Array.isArray(product.variants) ? [] : product.variants;

    if (options.length > MAX_VARIANT_OPTIONS) {
      return {
        success: false,
        error: `Un produit ne peut pas avoir plus de ${MAX_VARIANT_OPTIONS} options.`,
      };
    }
    for (const option of options) {
      if (!option.values || option.values.length === 0) {
        return {
          success: false,
          error: `L’option « ${option.name} » doit avoir au moins une valeur.`,
        };
      }
      if (option.values.length > MAX_VALUES_PER_OPTION) {
        return {
          success: false,
          error: `L’option « ${option.name} » ne peut pas dépasser ${MAX_VALUES_PER_OPTION} valeurs.`,
        };
      }
    }
    if (rawVariants.length > 0 && options.length === 0) {
      return {
        success: false,
        error: 'Des variantes existent sans option : ajoutez au moins une option ou supprimez les variantes.',
      };
    }
    const combinationCount = options.reduce(
      (total, option) => total * Math.max(1, option.values.length),
      1,
    );
    if (options.length > 0 && combinationCount > MAX_VARIANTS) {
      return {
        success: false,
        error: `Cette combinaison génère ${combinationCount} variantes, au-delà de la limite de ${MAX_VARIANTS}. Réduisez le nombre d’options ou de valeurs.`,
      };
    }

    // `normalizeVariants` filtre les entrées illisibles SANS prévenir : on
    // mesure d'abord la perte réelle, sinon les avertissements seraient
    // toujours vides et l'appelant croirait la matrice intacte.
    const keptVariants = normalizeVariants(rawVariants, options);
    const droppedByNormalization = rawVariants.length - keptVariants.length;
    if (droppedByNormalization > 0) {
      warnings.push(
        `${droppedByNormalization} variante(s) illisible(s) ou hors matrice ont été écartées.`
      );
    }
    const { variants, dropped } = buildVariantMatrix(options, keptVariants, price);
    if (dropped.length > 0) {
      warnings.push(
        `${dropped.length} variante(s) retirée(s) : leurs options ne font plus partie du produit.`
      );
    }
    const invalidVariant = variants.find(
      (variant) =>
        !Number.isFinite(Number(variant.price)) || Number(variant.price) <= 0,
    );
    if (invalidVariant) {
      return {
        success: false,
        error: `La variante « ${invalidVariant.name || 'sans nom'} » doit avoir un prix strictement supérieur à 0.`,
      };
    }
    // Le stock global doit refléter la matrice : c'est lui qui pilote les
    // listes, les compteurs et le fallback « produit sans variante ».
    const stockValue = options.length > 0
      ? variants.reduce((total, variant) => total + Math.max(0, Math.round(Number(variant.stock) || 0)), 0)
      : Math.max(0, Math.round(Number(product.stock) || 0));

    // --- Prix de gros -----------------------------------------------------
    // Les paliers sont canonicalisés avant écriture : prix unitaire < prix de
    // détail, quantités uniques, paliers dégressifs. La restauration n'a pas de
    // prix de gros : les champs sont vidés pour éviter tout affichage fantôme.
    let wholesaleTiers: Array<{ minQty: number; price: number; unitPrice?: number }> = [];
    if (storeVertical === 'food') {
      if (
        (Array.isArray(product.wholesaleTiers) && product.wholesaleTiers.length > 0) ||
        product.wholesalePrice
      ) {
        warnings.push('Le prix de gros n’est pas disponible pour la restauration : il a été retiré.');
      }
    } else {
      const rawTiers =
        Array.isArray(product.wholesaleTiers) && product.wholesaleTiers.length > 0
          ? product.wholesaleTiers
          : product.wholesalePrice && product.wholesaleMinQty
            ? [{ minQty: Number(product.wholesaleMinQty), price: Number(product.wholesalePrice) }]
            : [];
      const wholesaleResult = normalizeWholesaleTiersForSave(rawTiers, price);
      if (wholesaleResult.error) {
        return { success: false, error: wholesaleResult.error };
      }
      wholesaleTiers = wholesaleResult.tiers;
    }
    const primaryWholesaleTier = wholesaleTiers[0];

    // Le formulaire d'édition reçoit des URLs `/api/products/{id}/image` (les
    // images base64 ne sont plus envoyées au client). S'il enregistre sans
    // toucher aux images, il renvoie ces URLs : on les remplace par les
    // valeurs d'origine pour ne pas persister une URL qui boucle sur elle-même.
    const INTERNAL_PRODUCT_IMAGE_RE = /^\/api\/products\/[0-9a-f-]+\/image(?:\?|$)/i;
    let existingProductImage: string | null = null;
    let existingProductImages: string[] = [];
    if (product.id && !product.id.startsWith('temp-')) {
      const [existingImageRow] = await db
        .select({ image: products.image, images: products.images })
        .from(products)
        .where(and(eq(products.id, product.id), eq(products.storeId, storeId)))
        .limit(1);
      existingProductImage = existingImageRow?.image ?? null;
      existingProductImages = Array.isArray(existingImageRow?.images)
        ? existingImageRow.images.filter(
            (img): img is string => typeof img === 'string' && !!img,
          )
        : [];
    }
    const resolveInternalImage = (value: string): string => {
      if (!INTERNAL_PRODUCT_IMAGE_RE.test(value)) return value;
      const indexMatch = /[?&]i=(\d+)/.exec(value);
      const index = indexMatch ? Number(indexMatch[1]) : null;
      const resolved =
        index !== null
          ? existingProductImages[index] ?? (index === 0 ? existingProductImage : null)
          : existingProductImage ?? existingProductImages[0] ?? null;
      return resolved && !INTERNAL_PRODUCT_IMAGE_RE.test(resolved) ? resolved : '';
    };

    const uploadCache = new Map<string, string>();
    const resolveImage = async (img: string): Promise<string> => {
      if (!img.startsWith('data:')) return img;
      const cached = uploadCache.get(img);
      if (cached) return cached;
      const r2Url = await uploadDataUriToR2(img, 'products').catch(() => null);
      const resolved = r2Url || img;
      uploadCache.set(img, resolved);
      return resolved;
    };

    const sourceImages: string[] = (
      Array.isArray(product.images) && product.images.length > 0
        ? product.images
        : product.image
          ? [product.image]
          : []
    )
      .filter((img): img is string => typeof img === 'string' && !!img)
      .map(resolveInternalImage)
      .filter(Boolean);

    const primaryImage = product.image ? resolveInternalImage(product.image) : '';
    if (primaryImage && !sourceImages.includes(primaryImage)) {
      sourceImages.unshift(primaryImage);
    }

    const imagesValue: string[] = [];
    for (const source of sourceImages) {
      const resolved = await resolveImage(source);
      if (!imagesValue.includes(resolved)) imagesValue.push(resolved);
    }

    let imageValue: string | null = imagesValue[0] ?? null;
    if (!imageValue && primaryImage) {
      imageValue = await resolveImage(primaryImage);
    }

    let descriptionValue = product.description;
    if (typeof descriptionValue === 'string') {
      const decoded = decodeDescription(descriptionValue);
      if (decoded.blocks) {
        const draftCheck = validateDescriptionBlocks(decoded.blocks, true);
        if (draftCheck.error) return { success: false, error: draftCheck.error };
        const resolvedBlocks = [];
        for (const block of draftCheck.blocks) {
          if (block.type === 'image' && block.src.startsWith('data:')) {
            const uploaded = await uploadDataUriToR2(block.src, 'products').catch(() => null);
            if (!uploaded) return { success: false, error: 'Impossible de téléverser une image de description. Vérifiez la configuration du stockage ou utilisez une URL HTTPS.' };
            resolvedBlocks.push({ ...block, src: uploaded });
          } else resolvedBlocks.push(block);
        }
        const checked = validateDescriptionBlocks(resolvedBlocks);
        if (checked.error) return { success: false, error: checked.error };
        descriptionValue = encodeDescription(checked.blocks);
      }
    }
    const dataToSave = {
      storeId,
      name,
      price: String(price),
      originalPrice: (product.originalPrice || product.original_price)?.toString(),
      category: product.category,
      image: imageValue,
      images: imagesValue,
      unit: product.unit || null,
      deliveryTime: isDigitalStore ? null : product.deliveryTime || null,
      preparationTime: isDigitalStore ? null : product.preparationTime || null,
      // Vente sans stock : un fichier se télécharge indéfiniment.
      stock: isDigitalStore ? 0 : stockValue,
      lowStockThreshold:
        typeof product.lowStockThreshold === 'number' &&
        Number.isFinite(product.lowStockThreshold) &&
        product.lowStockThreshold >= 0
          ? Math.floor(product.lowStockThreshold)
          : null,
      barcode: (() => {
        const code = String(product.barcode || '').trim()
        // Les douchettes ne tapent que des caractères lisibles : on nettoie les
        // espaces parasites et on refuse un code plus long qu'un CODE-128 étendu.
        return code ? code.slice(0, 64) : null
      })(),
      mainCategory: product.mainCategory || product.main_category,
      description: descriptionValue,
      isOnline: isDigitalStore ? true : product.isOnline !== undefined ? product.isOnline : true,
      wholesalePrice: primaryWholesaleTier ? String(primaryWholesaleTier.price) : null,
      wholesaleMinQty: primaryWholesaleTier ? primaryWholesaleTier.minQty : null,
      wholesaleTiers,
      businessType: storeVertical,
      options,
      variants,
      /*
       * Métadonnées du fichier. `undefined` (champ absent de l'appelant) laisse
       * la valeur existante intacte : un import ou une mise à jour partielle ne
       * doit pas effacer la licence saisie la veille.
       */
      digitalLicense: product.digitalLicense === undefined
        ? undefined
        : isDigitalStore
          ? String(product.digitalLicense || '').trim().slice(0, 400) || null
          : null,
      digitalVersion: product.digitalVersion === undefined
        ? undefined
        : isDigitalStore
          ? String(product.digitalVersion || '').trim().slice(0, 40) || null
          : null,
      digitalMaxDownloads: product.digitalMaxDownloads === undefined
        ? undefined
        : isDigitalStore
          ? (() => {
              const value = Number(product.digitalMaxDownloads);
              if (!Number.isFinite(value) || value <= 0) return null;
              return Math.min(Math.trunc(value), 1000);
            })()
          : null,
      /*
       * V2 : type d'offre et verbe. Le type ne change pas après la première
       * vente (une réservation ne devient pas un fichier) : on l'accepte à la
       * création, puis on l'ignore silencieusement sur une fiche déjà vendue.
       */
      digitalKind: product.digitalKind === undefined
        ? undefined
        : isDigitalStore
          ? normalizeDigitalKind(product.digitalKind)
          : 'file',
      digitalCta: product.digitalCta === undefined
        ? undefined
        : isDigitalStore
          ? (ctaAllowed(product.digitalKind, product.digitalCta)
              ? normalizeDigitalCta(product.digitalCta)!
              : DIGITAL_KINDS[normalizeDigitalKind(product.digitalKind)].defaultCta)
          : 'buy',
      digitalMinPrice: product.digitalMinPrice === undefined
        ? undefined
        : isDigitalStore
          ? (() => {
              const value = Number(product.digitalMinPrice);
              if (!Number.isFinite(value) || value <= 0) return null;
              return String(Math.min(value, 100000000));
            })()
          : null,
      digitalReleaseAt: product.digitalReleaseAt === undefined
        ? undefined
        : isDigitalStore && product.digitalReleaseAt
          ? (() => {
              const when = new Date(String(product.digitalReleaseAt));
              return Number.isNaN(when.getTime()) ? null : when;
            })()
          : null,
      digitalDepositPct: product.digitalDepositPct === undefined
        ? undefined
        : isDigitalStore
          ? (() => {
              const value = Number(product.digitalDepositPct);
              if (!Number.isFinite(value) || value <= 0) return null;
              return Math.min(Math.trunc(value), 100);
            })()
          : null,
      digitalCapacity: product.digitalCapacity === undefined
        ? undefined
        : isDigitalStore
          ? (() => {
              const value = Number(product.digitalCapacity);
              if (!Number.isFinite(value) || value <= 0) return null;
              return Math.min(Math.trunc(value), 100000);
            })()
          : null,
      digitalJoinUrl: product.digitalJoinUrl === undefined
        ? undefined
        : isDigitalStore
          ? (() => {
              const url = String(product.digitalJoinUrl || '').trim().slice(0, 500);
              return url || null;
            })()
          : null,
      /*
       * Les liens sont le contenu payant : assainis ici, jamais dans l'écran
       * seul. Une URL `javascript:` envoyée à la main est écartée.
       */
      digitalLinks: product.digitalLinks === undefined
        ? undefined
        : isDigitalStore
          ? sanitizeDigitalLinks(product.digitalLinks)
          : [],
      digitalQuestions: product.digitalQuestions === undefined
        ? undefined
        : isDigitalStore
          ? sanitizeDigitalQuestions(product.digitalQuestions)
          : [],
      digitalMaxActivations: product.digitalMaxActivations === undefined
        ? undefined
        : isDigitalStore
          ? Math.min(50, Math.max(1, Math.trunc(Number(product.digitalMaxActivations)) || 1))
          : 1,
      /*
       * Versions du contenu : le fichier est déjà sur R2 (la clé vient de la
       * confirmation d'envoi). On assainit quand même : le navigateur n'est
       * jamais cru sur parole.
       */
      digitalVariants: product.digitalVariants === undefined
        ? undefined
        : isDigitalStore
          ? sanitizeDigitalVariants(product.digitalVariants)
          : [],
      /* Jamais envoyés par le formulaire : seulement remis à zéro ci-dessous. */
      digitalFileKey: undefined as string | null | undefined,
      digitalFileName: undefined as string | null | undefined,
      digitalFileSize: undefined as number | null | undefined,
      digitalFileType: undefined as string | null | undefined,
    };

    /*
     * Un champ qui n'appartient pas à la nature est vidé, pas seulement caché.
     * Sinon une requête fabriquée à la main dépose un fichier sur un accès, ou
     * des conditions de téléchargement sur un rendez-vous.
     */
    const kindInput = product.digitalKind ?? dataToSave.digitalKind;
    if (isDigitalStore && kindInput !== undefined) {
      const kind = normalizeDigitalKind(kindInput);
      const fields = digitalFields(kind);
      if (!fields.includes('fileConditions')) {
        dataToSave.digitalVersion = null;
        dataToSave.digitalLicense = null;
        dataToSave.digitalMaxDownloads = null;
      }
      if (!fields.includes('release')) dataToSave.digitalReleaseAt = null;
      if (!fields.includes('deposit')) dataToSave.digitalDepositPct = null;
      if (!fields.includes('capacity')) dataToSave.digitalCapacity = null;
      if (!fields.includes('joinUrl')) dataToSave.digitalJoinUrl = null;
      if (!fields.includes('links')) dataToSave.digitalLinks = [];
      if (!fields.includes('variants')) dataToSave.digitalVariants = [];
      if (!fields.includes('questions')) dataToSave.digitalQuestions = [];
      if (!fields.includes('activations')) dataToSave.digitalMaxActivations = 1;
      if (kind === 'access') {
        /* Un accès n'a pas de fichier : on ne garde pas un dépôt fantôme. */
        dataToSave.digitalFileKey = null;
        dataToSave.digitalFileName = null;
        dataToSave.digitalFileSize = null;
        dataToSave.digitalFileType = null;
      }
    }

    let savedProduct;
    if (product.id && !product.id.startsWith('temp-')) {
      // Le filtre boutique est indissociable de l'id : sans lui, un vendeur
      // pouvait réécrire le produit d'un concurrent.
      [savedProduct] = await db
        .update(products)
        .set(dataToSave)
        .where(and(eq(products.id, product.id), eq(products.storeId, storeId)))
        .returning();
    } else {
      [savedProduct] = await db
        .insert(products)
        .values(dataToSave)
        .returning();
    }

    if (!savedProduct) return { success: false, error: 'Produit introuvable' };

    // --- V2 (B1/B3) : table relationnelle + historique gelé de la matrice ---
    await syncProductVariants(
      db,
      savedProduct.id,
      options,
      variants,
      product.id && !product.id.startsWith('temp-') ? 'update' : 'create'
    );

    refreshTag('marketplace');
    refreshTag(`products:${storeId}`);

    const safe = {
      id: savedProduct.id,
      storeId: savedProduct.storeId,
      name: savedProduct.name,
      price: Number(savedProduct.price) || 0,
      originalPrice: savedProduct.originalPrice ? Number(savedProduct.originalPrice) : null,
      stock: Number(savedProduct.stock) || 0,
      category: savedProduct.category,
      mainCategory: savedProduct.mainCategory,
      image: savedProduct.image,
      images: sanitizeStringArray(savedProduct.images),
      unit: savedProduct.unit || undefined,
      deliveryTime: savedProduct.deliveryTime || undefined,
      preparationTime: savedProduct.preparationTime || undefined,
      description: savedProduct.description,
      isOnline: savedProduct.isOnline,
      views: Number(savedProduct.views) || 0,
      wholesalePrice: savedProduct.wholesalePrice ? Number(savedProduct.wholesalePrice) : null,
      wholesaleMinQty: savedProduct.wholesaleMinQty,
      wholesaleTiers: sanitizeWholesaleTiers(savedProduct.wholesaleTiers),
      businessType: savedProduct.businessType,
      digitalFileName: savedProduct.digitalFileName,
      digitalFileSize: savedProduct.digitalFileSize ? Number(savedProduct.digitalFileSize) : null,
      digitalLicense: savedProduct.digitalLicense,
      digitalVersion: savedProduct.digitalVersion,
      digitalMaxDownloads: savedProduct.digitalMaxDownloads,
      digitalKind: savedProduct.digitalKind,
      digitalCta: savedProduct.digitalCta,
      digitalMinPrice: savedProduct.digitalMinPrice ? Number(savedProduct.digitalMinPrice) : null,
      digitalReleaseAt: savedProduct.digitalReleaseAt
        ? (savedProduct.digitalReleaseAt instanceof Date
            ? savedProduct.digitalReleaseAt.toISOString()
            : String(savedProduct.digitalReleaseAt))
        : null,
      digitalDepositPct: savedProduct.digitalDepositPct,
      digitalCapacity: savedProduct.digitalCapacity,
      digitalJoinUrl: savedProduct.digitalJoinUrl,
      options: sanitizeOptions(savedProduct.options),
      variants: sanitizeVariants(savedProduct.variants),
      createdAt: savedProduct.createdAt ? (savedProduct.createdAt instanceof Date ? savedProduct.createdAt.toISOString() : String(savedProduct.createdAt)) : null,
    };

    return { success: true, product: toClientProduct(safe), warnings };
  } catch (error: unknown) {
    console.error('Error saving product with Drizzle:', error);
    let errorMessage = 'Unknown error';
    if (error instanceof Error) {
      errorMessage = error.message;
    } else if (typeof error === 'string') {
      errorMessage = error;
    } else {
      try {
        errorMessage = JSON.stringify(error);
      } catch {
        errorMessage = String(error);
      }
    }
    return { success: false, error: errorMessage };
  }
}

export async function deleteProductAction(id: string, storeId: string) {
  try {
    const access = await requireStoreAccess(storeId);
    if (!access.ok) return { success: false, error: access.error };
    if (!id) return { success: false, error: 'Produit introuvable' };

    const deleted = await db
      .delete(products)
      .where(and(eq(products.id, id), eq(products.storeId, storeId)))
      .returning({ id: products.id });
    if (deleted.length === 0) return { success: false, error: 'Produit introuvable' };

    refreshTag('marketplace');
    refreshTag(`products:${storeId}`);
    return { success: true };
  } catch (error: unknown) {
    console.error('Error deleting product with Drizzle:', error);
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Duplique un produit, fichier compris.
 *
 * Un vendeur de fichiers décline souvent un même contenu (formats, éditions,
 * packs). Retaper la fiche — et re-téléverser le fichier — à chaque fois est
 * une perte de temps : la copie reprend tout sauf les ventes et l'état de
 * publication. La clé R2 est réutilisée telle quelle : un même objet peut
 * servir plusieurs fiches de la même boutique.
 */
export async function duplicateProductAction(id: string, storeId: string) {
  try {
    const access = await requireStoreAccess(storeId);
    if (!access.ok) return { success: false, error: access.error };
    if (!id) return { success: false, error: 'Produit introuvable' };

    const [source] = await db
      .select()
      .from(products)
      .where(and(eq(products.id, id), eq(products.storeId, storeId)))
      .limit(1);
    if (!source) return { success: false, error: 'Produit introuvable' };

    const { id: _id, createdAt: _createdAt, views: _views, boostedViews: _boostedViews, ...rest } = source;
    const [copy] = await db
      .insert(products)
      .values({
        ...rest,
        name: `${source.name} (copie)`.slice(0, 160),
        // Une copie ne part pas en ligne toute seule : le vendeur la relit
        // d'abord (prix, fichier, description), puis la publie.
        isOnline: false,
        barcode: null,
        views: 0,
        boostedViews: 0,
      })
      .returning({ id: products.id });

    refreshTag(`products:${storeId}`);
    refreshTag('marketplace');
    // Les variantes de la source sont recopiées dans le JSON par la copie de
    // ligne ; on réaligne seulement la table de synchronisation.
    resyncVariantsFromJson(db, [copy.id]).catch(() => undefined);
    return { success: true, id: copy.id };
  } catch (error: unknown) {
    console.error('Error duplicating product:', error);
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function bulkDeleteProductsAction(ids: string[], storeId: string) {
  try {
    const access = await requireStoreAccess(storeId);
    if (!access.ok) return { success: false, error: access.error };

    const targets = (ids || []).filter((id) => typeof id === 'string' && id.length > 0);
    if (targets.length === 0) return { success: false, error: 'Aucun produit sélectionné' };

    // Le filtre boutique empêche de supprimer les produits d'un autre vendeur
    // en y glissant des identifiants.
    const deleted = await db
      .delete(products)
      .where(and(inArray(products.id, targets), eq(products.storeId, storeId)))
      .returning({ id: products.id });
    if (deleted.length === 0) return { success: false, error: 'Aucun produit supprimable' };

    refreshTag('marketplace');
    refreshTag(`products:${storeId}`);
    return { success: true, deleted: deleted.length };
  } catch (error: unknown) {
    console.error('Error bulk deleting products with Drizzle:', error);
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Applique une modification commune à plusieurs produits de la boutique.
 *
 * Les identifiants sont toujours filtrés par `storeId` : glisser l'id d'un
 * concurrent dans la sélection ne permet donc ni de le lire ni de l'écrire.
 * Les produits à variantes voient leurs prix de variantes évoluer avec le prix
 * de base ; leur stock global est laissé intact (il est la somme de la
 * matrice), et le nombre de produits concernés est signalé à l'appelant.
 */
export async function bulkUpdateProductsAction(
  ids: string[],
  storeId: string,
  rawPatch: BulkProductPatch,
): Promise<BulkUpdateResult> {
  const failure = (error: string): BulkUpdateResult => ({
    success: false,
    error,
    updated: 0,
    stockSkipped: 0,
    skipped: 0,
    errors: [],
    updates: [],
  });

  try {
    if (!storeId || typeof storeId !== 'string') return failure('Boutique inconnue');

    const access = await requireStoreAccess(storeId);
    if (!access.ok) return failure(access.error);

    const targets = Array.from(
      new Set(
        (Array.isArray(ids) ? ids : []).filter(
          (id): id is string => typeof id === 'string' && id.length > 0,
        ),
      ),
    );
    if (targets.length === 0) return failure('Aucun produit sélectionné');
    if (targets.length > MAX_BULK_PRODUCTS) {
      return failure(
        `Vous ne pouvez pas modifier plus de ${MAX_BULK_PRODUCTS} produits à la fois.`,
      );
    }

    const patch = sanitizeBulkPatch(rawPatch);
    const validationError = validateBulkPatch(patch);
    if (validationError) return failure(validationError);

    // La verticale est celle de la BOUTIQUE : elle décide des catégories
    // autorisées, exactement comme pour l'enregistrement d'un produit seul.
    const [storeRow] = await db
      .select({ businessType: stores.businessType })
      .from(stores)
      .where(eq(stores.id, storeId))
      .limit(1);
    if (!storeRow) return failure('Boutique introuvable');
    const storeVertical = asVertical(storeRow.businessType);

    if (patch.category) {
      const wantedCategories = [patch.category.mainCategory, patch.category.category]
        .map((name) => String(name || '').trim())
        .filter(Boolean);
      if (wantedCategories.length > 0) {
        const categoryRows = await db
          .select({ name: productCategories.name, businessType: productCategories.businessType })
          .from(productCategories)
          .where(inArray(productCategories.name, [...new Set(wantedCategories)]));
        for (const row of categoryRows) {
          if (asVertical(row.businessType) !== storeVertical) {
            return failure(
              storeVertical === 'food'
                ? `La catégorie « ${row.name} » n'appartient pas à la restauration.`
                : `La catégorie « ${row.name} » n'appartient pas au commerce.`,
            );
          }
        }
      }
    }

    const rows = await db
      .select({
        id: products.id,
        price: products.price,
        stock: products.stock,
        options: products.options,
        variants: products.variants,
      })
      .from(products)
      .where(and(inArray(products.id, targets), eq(products.storeId, storeId)));

    if (rows.length === 0) return failure('Aucun produit modifiable dans cette boutique');

    const updates: BulkProductUpdate[] = [];
    const variantProductIds: string[] = [];
    const errors: string[] = [];
    let stockSkipped = 0;

    for (const row of rows) {
      const update: Partial<typeof products.$inferInsert> = {};
      const safeUpdate: BulkProductUpdate = { id: row.id };

      if (patch.price) {
        const currentPrice = Number(row.price) || 0;
        const nextPrice = applyPriceOperation(currentPrice, patch.price);
        update.price = String(nextPrice);
        safeUpdate.price = nextPrice;

        // Le prix affiché est celui de la variante : sans alignement, le
        // catalogue afficherait l'ancien tarif et une réédition écraserait la
        // nouvelle valeur. Les stocks de variantes ne bougent pas.
        const variants = (Array.isArray(row.variants) ? row.variants : []) as ProductVariantDef[];
        if (variants.length > 0) {
          const nextVariants = variants.map((variant) => ({
            ...variant,
            price: applyPriceOperation(Number(variant.price) || currentPrice, patch.price!),
          }));
          update.variants = nextVariants;
          safeUpdate.variants = nextVariants;
          variantProductIds.push(row.id);
        }
      }

      if (patch.stock) {
        const options = normalizeOptions(row.options);
        const variants = Array.isArray(row.variants) ? row.variants : [];
        if (options.length > 0 && variants.length > 0) {
          // Le stock d'un produit à variantes est la somme de sa matrice :
          // l'écraser globalement créerait un écart avec les variantes.
          stockSkipped += 1;
        } else {
          const nextStock = applyStockOperation(Number(row.stock) || 0, patch.stock);
          update.stock = nextStock;
          safeUpdate.stock = nextStock;
        }
      }

      if (patch.category) {
        if (patch.category.mainCategory) {
          update.mainCategory = patch.category.mainCategory;
          safeUpdate.mainCategory = patch.category.mainCategory;
        }
        if (patch.category.category) {
          update.category = patch.category.category;
          safeUpdate.category = patch.category.category;
        }
      }

      if (patch.unit !== undefined) {
        update.unit = patch.unit;
        safeUpdate.unit = patch.unit;
      }

      if (patch.isOnline !== undefined) {
        update.isOnline = patch.isOnline;
        safeUpdate.isOnline = patch.isOnline;
      }

      if (Object.keys(update).length === 0) continue;

      await db
        .update(products)
        .set(update)
        .where(and(eq(products.id, row.id), eq(products.storeId, storeId)));
      updates.push(safeUpdate);
    }

    // La table relationnelle doit refléter les nouveaux prix de variantes.
    // L'historique de matrice n'est pas dupliqué ici : seule la structure a
    // changé de prix, pas la composition du produit.
    if (variantProductIds.length > 0) {
      try {
        await resyncVariantsFromJson(db, variantProductIds);
      } catch (error) {
        console.error('Error resyncing variants after bulk price update:', error);
        errors.push(
          "Les prix ont été enregistrés, mais la table des variantes n'a pas pu être resynchronisée. Réenregistrez un des produits concernés.",
        );
      }
    }

    refreshTag('marketplace');
    refreshTag(`products:${storeId}`);

    return {
      success: true,
      updated: updates.length,
      stockSkipped,
      skipped: targets.length - rows.length,
      errors,
      updates,
    };
  } catch (error: unknown) {
    console.error('Error bulk updating products with Drizzle:', error);
    return failure(error instanceof Error ? error.message : String(error));
  }
}

export async function getProductsAction(
  storeId: string, 
  offset: number = 0, 
  limit: number = 10, 
  search: string = '',
  options: { productType?: 'all' | 'pos' | 'marketplace', businessType?: 'all' | BusinessVertical } = {}
) {
    try {
      const access = await requireStoreAccess(storeId);
      if (!access.ok) return { success: false, error: access.error };

      const conditions = [eq(products.storeId, storeId)];

    if (options.productType && options.productType !== 'all') {
      if (options.productType === 'pos') {
        conditions.push(eq(products.isOnline, false));
      } else if (options.productType === 'marketplace') {
        conditions.push(eq(products.isOnline, true));
      }
    }

    if (options.businessType && options.businessType !== 'all') {
      conditions.push(eq(products.businessType, options.businessType));
    }

    // Garde-fou : la liste d'une boutique ne montre que ses produits. Le type
    // vient de la boutique, mis en cache pour ne pas requêter `stores` à chaque filtre.
    {
      const storeVertical = await getCachedStoreVertical(storeId);
      conditions.push(eq(products.businessType, storeVertical));
    }

    if (search) {
      conditions.push(sql`${products.name} ILIKE ${`%${search}%`}`);
    }

    const whereClause = and(...conditions);

    const [productsList, [{ count: totalCount }]] = await Promise.all([
      db.select(lightweightProductFields)
        .from(products)
        .where(whereClause)
        .orderBy(desc(products.createdAt))
        .limit(limit)
        .offset(offset),
      db.select({ count: sql<number>`count(*)` })
        .from(products)
        .where(whereClause)
    ]);

    const total = Number(totalCount) || 0;

    return {
      success: true,
      products: toClientProducts((productsList || []).map((p) => {
        // Nettoyage à la lecture : d'anciennes fiches stockaient des objets
        // `{}` ou des variantes orphelines, l'éditeurvendeur ne doit jamais les
        // récupérer tels quels.
        const options = normalizeOptions(p.options);
        return {
          ...p,
          price: parseFloat(p.price ?? '') || 0,
          originalPrice: p.originalPrice ? parseFloat(p.originalPrice) : undefined,
          isOnline: p.isOnline !== false,
          wholesalePrice: p.wholesalePrice ? parseFloat(p.wholesalePrice) : undefined,
          wholesaleMinQty: p.wholesaleMinQty,
          mainCategory: p.mainCategory,
          businessType: p.businessType,
          options: sanitizeOptions(options),
          variants: options.length > 0 ? sanitizeVariants(normalizeVariants(p.variants, options)) : [],
          images: sanitizeStringArray(p.images),
          wholesaleTiers: sanitizeWholesaleTiers(p.wholesaleTiers)
        };
      })),
      hasMore: total > (offset + productsList.length),
      total
    };
  } catch (error: unknown) {
    console.error('Error fetching products with Drizzle:', error);
    return { success: false, error: error instanceof Error ? error.message : String(error), products: [], total: 0 };
  }
}

const getCachedStoreVertical = (storeId: string) =>
  unstable_cache(
    async () => {
      const [storeRow] = await db
        .select({ businessType: stores.businessType })
        .from(stores)
        .where(eq(stores.id, storeId))
        .limit(1);
      return asVertical(storeRow?.businessType);
    },
    ['store-vertical', storeId],
    {
      tags: [`store:${storeId}`],
      revalidate: 86400,
    }
  )();

const fetchCachedStockCounts = (storeId: string) =>
  unstable_cache(
    async () => {
      const rows = await db
        .select({
          id: products.id,
          stock: products.stock,
          options: products.options,
          variants: products.variants,
        })
        .from(products)
        .where(eq(products.storeId, storeId));
      const stock: Record<string, number> = {};
      for (const r of rows) {
        const options = normalizeOptions(r.options);
        if (options.length > 0) {
          const variants = normalizeVariants(r.variants, options);
          stock[r.id] = variants.reduce(
            (total, variant) =>
              total + Math.max(0, Math.round(Number(variant.stock) || 0)),
            0,
          );
          continue;
        }
        stock[r.id] = Number(r.stock ?? 0);
      }
      return stock;
    },
    ['store-stock-counts', storeId],
    {
      tags: [`products:${storeId}`],
      revalidate: 120,
    }
  )();

export async function getStockCountsAction(storeId: string): Promise<{ ok: boolean; stock?: Record<string, number>; error?: string }> {
  try {
    const access = await requireStoreAccess(storeId);
    if (!access.ok) return { ok: false, error: access.error };

    const stock = await fetchCachedStockCounts(storeId);
    return { ok: true, stock };
  } catch (error: unknown) {
    console.error('Error fetching stock counts with Drizzle:', error);
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Récupère la liste des boutiques accessibles pour l'utilisateur courant
 * (Boutiques dont il est propriétaire ou membre du personnel avec droits d'inventaire).
 */
export async function getUserManageableStoresAction(): Promise<{
  success: boolean;
  stores?: Array<{ id: string; name: string; slug: string; businessType: string; isOwner: boolean }>;
  error?: string;
}> {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { success: false, error: 'Non authentifié' };

    const [profile] = await db
      .select({ isSuperAdmin: profiles.isSuperAdmin })
      .from(profiles)
      .where(eq(profiles.id, user.id))
      .limit(1);

    if (profile?.isSuperAdmin) {
      const allStores = await db.select().from(stores).orderBy(desc(stores.createdAt));
      return {
        success: true,
        stores: allStores.map((s) => ({
          id: s.id,
          name: s.name,
          slug: s.slug,
          businessType: s.businessType,
          isOwner: s.userId === user.id,
        })),
      };
    }

    const ownedStores = await db
      .select()
      .from(stores)
      .where(eq(stores.userId, user.id))
      .orderBy(desc(stores.createdAt));

    const staffStores = await db
      .select({
        id: stores.id,
        name: stores.name,
        slug: stores.slug,
        businessType: stores.businessType,
        userId: stores.userId,
      })
      .from(storeStaff)
      .innerJoin(stores, eq(storeStaff.storeId, stores.id))
      .where(eq(storeStaff.userId, user.id));

    const storeMap = new Map<string, { id: string; name: string; slug: string; businessType: string; isOwner: boolean }>();

    for (const s of ownedStores) {
      storeMap.set(s.id, {
        id: s.id,
        name: s.name,
        slug: s.slug,
        businessType: s.businessType,
        isOwner: true,
      });
    }

    for (const s of staffStores) {
      if (!storeMap.has(s.id)) {
        storeMap.set(s.id, {
          id: s.id,
          name: s.name,
          slug: s.slug,
          businessType: s.businessType,
          isOwner: false,
        });
      }
    }

    return { success: true, stores: Array.from(storeMap.values()) };
  } catch (error: unknown) {
    console.error('Error fetching user manageable stores:', error);
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Exporte l'ensemble des produits d'une boutique (avec toutes les métadonnées complètes)
 */
export async function exportStoreProductsAction(
  storeId: string,
  filterIds?: string[]
): Promise<{
  success: boolean;
  products?: ProductImportItem[];
  store?: { id: string; name: string; businessType: string };
  error?: string;
}> {
  try {
    const access = await requireStoreAccess(storeId);
    if (!access.ok) return { success: false, error: access.error };

    const [storeRow] = await db
      .select({ id: stores.id, name: stores.name, businessType: stores.businessType })
      .from(stores)
      .where(eq(stores.id, storeId))
      .limit(1);

    if (!storeRow) return { success: false, error: 'Boutique introuvable' };

    const conditions = [eq(products.storeId, storeId)];
    if (filterIds && filterIds.length > 0) {
      conditions.push(inArray(products.id, filterIds));
    }

    const rows = await db
      .select(lightweightProductFields)
      .from(products)
      .where(and(...conditions))
      .orderBy(desc(products.createdAt));

    const exportList: ProductImportItem[] = rows.map((p) => {
      const options = normalizeOptions(p.options);
      const variants = options.length > 0 ? normalizeVariants(p.variants, options) : [];
      const images = Array.isArray(p.images) ? (p.images as string[]) : p.image ? [p.image] : [];

      return {
        id: p.id,
        name: p.name,
        price: parseFloat(p.price ?? '') || 0,
        originalPrice: p.originalPrice ? parseFloat(p.originalPrice) : null,
        stock: Number(p.stock) || 0,
        category: p.category || 'Général',
        mainCategory: p.mainCategory || 'Divers',
        unit: p.unit || 'pièce',
        description: p.description || '',
        image: p.image || images[0] || '',
        images,
        isOnline: p.isOnline !== false,
        businessType: asVertical(p.businessType),
        deliveryTime: p.deliveryTime || '',
        preparationTime: p.preparationTime || '',
        wholesalePrice: p.wholesalePrice ? parseFloat(p.wholesalePrice) : null,
        wholesaleMinQty: p.wholesaleMinQty || null,
        wholesaleTiers: Array.isArray(p.wholesaleTiers) ? (p.wholesaleTiers as Array<{ minQty: number; price: number }>) : [],
        options,
        variants,
      };
    });

    return {
      success: true,
      products: exportList,
      store: storeRow,
    };
  } catch (error: unknown) {
    console.error('Error exporting store products:', error);
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Importe par lot une liste de produits dans une boutique cible
 */
export async function importProductsBatchAction(
  targetStoreId: string,
  items: ProductImportItem[],
  options: {
    duplicateStrategy: 'skip' | 'update' | 'create_new';
    resetStock?: boolean;
    forceOnlineStatus?: 'keep' | 'online' | 'pos';
  } = { duplicateStrategy: 'skip' }
): Promise<{
  success: boolean;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  totalProcessed: number;
  errors: string[];
  error?: string;
}> {
  try {
    const access = await requireStoreAccess(targetStoreId);
    if (!access.ok) {
      return {
        success: false,
        createdCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        totalProcessed: 0,
        errors: [access.error],
        error: access.error,
      };
    }

    if (!items || items.length === 0) {
      return {
        success: false,
        createdCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        totalProcessed: 0,
        errors: ['Aucun produit à importer'],
        error: 'Aucun produit à importer',
      };
    }

    // 1. Vérification des quotas d'abonnement
    const [targetStore] = await db.select().from(stores).where(eq(stores.id, targetStoreId)).limit(1);
    if (!targetStore) return { success: false, createdCount: 0, updatedCount: 0, skippedCount: 0, totalProcessed: 0, errors: ['Boutique introuvable'], error: 'Boutique introuvable' };

    const [profile] = await db.select().from(profiles).where(eq(profiles.id, targetStore.userId)).limit(1);
    const [{ count: currentCountRaw }] = await db
      .select({ count: sql<number>`count(*)` })
      .from(products)
      .where(eq(products.storeId, targetStoreId));

    const currentCount = Number(currentCountRaw) || 0;
    const tier = profile?.subscriptionTier;
    const limit = tier === 'STARTER' ? 50 : tier === 'PRO' ? 500 : tier === 'ENTERPRISE' ? 999999 : 50;

    // 2. Pré-chargement du cache des catégories existantes pour la boutique cible
    const existingCategories = await db
      .select({ id: categories.id, name: categories.name })
      .from(categories)
      .where(eq(categories.storeId, targetStoreId));

    const categoryMap = new Map<string, string>();
    for (const c of existingCategories) {
      categoryMap.set(c.name.trim().toLowerCase(), c.id);
    }

    // 3. Pré-chargement des produits existants pour détection des doublons
    const existingProducts = await db
      .select({ id: products.id, name: products.name })
      .from(products)
      .where(eq(products.storeId, targetStoreId));

    const productMap = new Map<string, string>();
    for (const p of existingProducts) {
      productMap.set(p.name.trim().toLowerCase(), p.id);
    }

    // Un même visuel peut être partagé par plusieurs fiches importées : on
    // téléverse une seule fois par lot.
    const importUploadCache = new Map<string, string>();

    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const itemErrors: string[] = [];

    // Helper pour créer ou récupérer une catégorie
    const resolveCategoryId = async (catName: string): Promise<string | null> => {
      const trimmed = catName.trim();
      if (!trimmed) return null;
      const lower = trimmed.toLowerCase();
      if (categoryMap.has(lower)) {
        return categoryMap.get(lower)!;
      }
      try {
        const [inserted] = await db
          .insert(categories)
          .values({
            storeId: targetStoreId,
            name: trimmed,
          })
          .returning({ id: categories.id });
        if (inserted) {
          categoryMap.set(lower, inserted.id);
          return inserted.id;
        }
      } catch {
        // Ignorer si déjà inséré en concurrence
      }
      return null;
    };

    /**
     * Les fichiers exportés contiennent des URLs internes
     * `/api/products/{id}/image` (l'export évite de transporter des
     * mégaoctets de base64). Réimporter ce fichier dans une autre boutique —
     * ou après avoir supprimé les produits d'origine — créait des fiches dont
     * l'unique photo pointait vers un produit inexistant : la carte affichait
     * « Visuel indisponible » alors que le vendeur avait bien fourni des
     * photos. On résout donc ces références vers les octets d'origine avant
     * l'enregistrement ; une référence morte est écartée au lieu d'être
     * recopiée indéfiniment.
     */
    const INTERNAL_IMAGE_REF_RE = /^\/api\/products\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/image(?:\?([^#]*))?$/i;
    const referencedIds = new Set<string>();
    const collectRefs = (value: unknown) => {
      if (typeof value !== 'string') return;
      const match = INTERNAL_IMAGE_REF_RE.exec(value.trim());
      if (match) referencedIds.add(match[1]);
    };
    for (const item of items) {
      collectRefs(item.image);
      if (Array.isArray(item.images)) item.images.forEach(collectRefs);
    }

    const referencedImages = new Map<string, { image: string | null; images: string[] }>();
    if (referencedIds.size > 0) {
      const referencedRows = await db
        .select({ id: products.id, image: products.image, images: products.images })
        .from(products)
        .where(inArray(products.id, Array.from(referencedIds)));
      for (const row of referencedRows) {
        referencedImages.set(row.id, {
          image: row.image ?? null,
          images: Array.isArray(row.images)
            ? row.images.filter((value): value is string => typeof value === 'string' && value.length > 0)
            : [],
        });
      }
    }

    const resolveImportedImage = (value: unknown, depth = 0): string => {
      if (typeof value !== 'string') return '';
      const ref = value.trim();
      if (!ref) return '';
      const match = INTERNAL_IMAGE_REF_RE.exec(ref);
      if (!match) return ref;
      if (depth >= 3) return '';
      const source = referencedImages.get(match[1]);
      if (!source) return '';
      const indexParam = new URLSearchParams(match[2] ?? '').get('i');
      const index = indexParam === null ? null : Number(indexParam);
      const next = index !== null && Number.isInteger(index) && index >= 0
        ? source.images[index] ?? (index === 0 ? source.image : null)
        : source.image ?? source.images[0] ?? null;
      return next ? resolveImportedImage(next, depth + 1) : '';
    };

    for (const item of items) {
      try {
        const name = String(item.name || '').trim();
        if (!name) {
          itemErrors.push(`Ligne ignorée : nom manquant.`);
          continue;
        }

        const price = Number(item.price);
        if (!Number.isFinite(price) || price < 0) {
          itemErrors.push(`Produit "${name}" ignoré : prix invalide (${item.price}).`);
          continue;
        }

        const lowerName = name.toLowerCase();
        const existingId = productMap.get(lowerName);

        if (existingId && options.duplicateStrategy === 'skip') {
          skippedCount++;
          continue;
        }

        // Vérification de limite avant chaque nouvelle création
        if (!existingId || options.duplicateStrategy === 'create_new') {
          if (currentCount + createdCount >= limit) {
            itemErrors.push(`Limite de ${limit} produits atteinte pour votre abonnement ${tier || 'STARTER'}. Certains produits n'ont pas pu être créés.`);
            break;
          }
        }

        // Variantes & options
        const normalizedOpts = normalizeOptions(item.options);
        let normalizedVars = normalizedOpts.length > 0 ? normalizeVariants(item.variants, normalizedOpts) : [];
        const { variants } = buildVariantMatrix(normalizedOpts, normalizedVars, price);
        normalizedVars = variants;

        // Stock handling
        let stockValue = options.resetStock
          ? 0
          : normalizedOpts.length > 0
            ? normalizedVars.reduce((total, v) => total + Math.max(0, Math.round(Number(v.stock) || 0)), 0)
            : Math.max(0, Math.round(Number(item.stock) || 0));

        if (options.resetStock && normalizedVars.length > 0) {
          normalizedVars = normalizedVars.map((v) => ({ ...v, stock: 0 }));
          stockValue = 0;
        }

        // Visibilité en ligne
        let isOnline = item.isOnline !== false;
        if (options.forceOnlineStatus === 'online') isOnline = true;
        if (options.forceOnlineStatus === 'pos') isOnline = false;

        // Catégorie
        const categoryName = item.category || 'Général';
        const categoryId = await resolveCategoryId(categoryName);

        // Images : les URLs internes sont résolues en octets réels (voir la
        // pré-analyse ci-dessus) et une référence morte est ignorée.
        const sourceImages = Array.isArray(item.images) && item.images.length > 0
          ? item.images
          : item.image
            ? [item.image]
            : [];
        const imagesList = Array.from(
          new Set(sourceImages.map((value) => resolveImportedImage(value)).filter(Boolean)),
        );
        const mainImageSource = resolveImportedImage(item.image) || imagesList[0] || null;

        // Import = même traitement que l'enregistrement d'une fiche : les
        // octets partent sur Cloudflare R2 et la base ne garde qu'une URL
        // publique. Sans cela, un import réinjecte du base64 (fiches lourdes)
        // ou, pire, des références `/api/products/{id}/image` qui meurent avec
        // les produits d'origine.
        const uploadImportedImage = async (value: string): Promise<string> => {
          if (!value.startsWith('data:')) return value;
          const cached = importUploadCache.get(value);
          if (cached) return cached;
          const r2Url = await uploadDataUriToR2(value, 'products').catch(() => null);
          const resolved = r2Url || value;
          importUploadCache.set(value, resolved);
          return resolved;
        };

        const uploadedImages: string[] = [];
        for (const value of imagesList) {
          const uploaded = await uploadImportedImage(value);
          if (uploaded && !uploadedImages.includes(uploaded)) uploadedImages.push(uploaded);
        }
        const mainImage = mainImageSource
          ? await uploadImportedImage(mainImageSource)
          : uploadedImages[0] || null;

        const dataToSave = {
          storeId: targetStoreId,
          categoryId,
          category: categoryName,
          mainCategory: item.mainCategory || 'Divers',
          name,
          description: item.description || null,
          price: String(price),
          originalPrice: item.originalPrice ? String(item.originalPrice) : null,
          // Un fichier se vend en illimité : aucun stock n'est importé.
          stock: asVertical(targetStore.businessType) === 'digital' ? 0 : stockValue,
          image: mainImage,
          images: uploadedImages,
          unit: item.unit || 'pièce',
          deliveryTime: item.deliveryTime || null,
          preparationTime: item.preparationTime || null,
          isOnline,
          wholesalePrice: item.wholesalePrice ? String(item.wholesalePrice) : null,
          wholesaleMinQty: item.wholesaleMinQty || null,
          wholesaleTiers: item.wholesaleTiers || [],
          businessType: asVertical(targetStore.businessType),
          options: normalizedOpts,
          variants: normalizedVars,
        };

        if (existingId && options.duplicateStrategy === 'update') {
          await db
            .update(products)
            .set(dataToSave)
            .where(and(eq(products.id, existingId), eq(products.storeId, targetStoreId)));
          updatedCount++;
        } else {
          const [inserted] = await db.insert(products).values(dataToSave).returning({ id: products.id });
          if (inserted) {
            productMap.set(lowerName, inserted.id);
            createdCount++;
          }
        }
      } catch (err: unknown) {
        itemErrors.push(`Erreur sur "${item.name}": ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    refreshTag('marketplace');
    refreshTag(`products:${targetStoreId}`);

    return {
      success: true,
      createdCount,
      updatedCount,
      skippedCount,
      totalProcessed: createdCount + updatedCount + skippedCount,
      errors: itemErrors,
    };
  } catch (error: unknown) {
    console.error('Error importing products batch:', error);
    return {
      success: false,
      createdCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      totalProcessed: 0,
      errors: [error instanceof Error ? error.message : String(error)],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Transfère ou copie des produits d'une boutique source vers une boutique cible
 */
export async function transferProductsBetweenStoresAction(
  sourceStoreId: string,
  targetStoreId: string,
  productIds: string[],
  options: {
    duplicateStrategy: 'skip' | 'update' | 'create_new';
    copyStock: boolean;
    priceAdjustmentPercent?: number;
    priceAdjustmentFixed?: number;
    forceOnlineStatus?: 'keep' | 'online' | 'pos';
  }
): Promise<{
  success: boolean;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  totalProcessed: number;
  errors: string[];
  error?: string;
}> {
  try {
    // 1. Contrôle d'accès sur la source ET sur la cible
    const sourceAccess = await requireStoreAccess(sourceStoreId);
    if (!sourceAccess.ok) return { success: false, createdCount: 0, updatedCount: 0, skippedCount: 0, totalProcessed: 0, errors: [sourceAccess.error], error: sourceAccess.error };

    const targetAccess = await requireStoreAccess(targetStoreId);
    if (!targetAccess.ok) return { success: false, createdCount: 0, updatedCount: 0, skippedCount: 0, totalProcessed: 0, errors: [targetAccess.error], error: targetAccess.error };

    if (sourceStoreId === targetStoreId) {
      return { success: false, createdCount: 0, updatedCount: 0, skippedCount: 0, totalProcessed: 0, errors: ['La boutique source et la boutique cible doivent être différentes.'], error: 'La boutique source et la boutique cible doivent être différentes.' };
    }

    // Un transfert entre une boutique commerce et une boutique restauration
    // ferait apparaitre des plats dans un shop (et l'inverse). On le refuse.
    const [verticalRows] = await db
      .select({
        source: stores.businessType,
        target: sql<string>`(SELECT business_type FROM stores WHERE id = ${targetStoreId})`,
      })
      .from(stores)
      .where(eq(stores.id, sourceStoreId))
      .limit(1);
    const sourceVertical = asVertical(verticalRows?.source);
    const targetVertical = asVertical(verticalRows?.target);
    if (sourceVertical !== targetVertical) {
      const error = "Le transfert est impossible entre une boutique commerce et une boutique restauration.";
      return { success: false, createdCount: 0, updatedCount: 0, skippedCount: 0, totalProcessed: 0, errors: [error], error };
    }

    // 2. Récupérer les produits source
    const conditions = [eq(products.storeId, sourceStoreId)];
    if (productIds && productIds.length > 0) {
      conditions.push(inArray(products.id, productIds));
    }

    const sourceRows = await db
      .select()
      .from(products)
      .where(and(...conditions));

    if (sourceRows.length === 0) {
      return { success: false, createdCount: 0, updatedCount: 0, skippedCount: 0, totalProcessed: 0, errors: ['Aucun produit trouvé dans la boutique source.'], error: 'Aucun produit trouvé.' };
    }

    // 3. Adapter les prix et les stocks selon les options choisies
    const priceMultiplier = 1 + (Number(options.priceAdjustmentPercent) || 0) / 100;
    const priceFixed = Number(options.priceAdjustmentFixed) || 0;

    const itemsToImport: ProductImportItem[] = sourceRows.map((p) => {
      const origPrice = parseFloat(p.price ?? '') || 0;
      let newPrice = origPrice;
      if (options.priceAdjustmentPercent !== undefined || options.priceAdjustmentFixed !== undefined) {
        newPrice = Math.max(0, Math.round(origPrice * priceMultiplier + priceFixed));
      }

      let newOriginalPrice = p.originalPrice ? parseFloat(p.originalPrice) : null;
      if (newOriginalPrice !== null && (options.priceAdjustmentPercent !== undefined || options.priceAdjustmentFixed !== undefined)) {
        newOriginalPrice = Math.max(0, Math.round(newOriginalPrice * priceMultiplier + priceFixed));
      }

      const optionsList = normalizeOptions(p.options);
      let variantsList = optionsList.length > 0 ? normalizeVariants(p.variants, optionsList) : [];

      if (variantsList.length > 0) {
        variantsList = variantsList.map((v) => {
          let varPrice = v.price;
          if (options.priceAdjustmentPercent !== undefined || options.priceAdjustmentFixed !== undefined) {
            varPrice = Math.max(0, Math.round(v.price * priceMultiplier + priceFixed));
          }
          return {
            ...v,
            price: varPrice,
            stock: options.copyStock ? v.stock : 0,
          };
        });
      }

      const stock = options.copyStock ? Number(p.stock) || 0 : 0;
      const images = Array.isArray(p.images) ? (p.images as string[]) : p.image ? [p.image] : [];

      return {
        name: p.name,
        price: newPrice,
        originalPrice: newOriginalPrice,
        stock,
        category: p.category || 'Général',
        mainCategory: p.mainCategory || 'Divers',
        unit: p.unit || 'pièce',
        description: p.description || '',
        image: p.image || images[0] || '',
        images,
        isOnline: p.isOnline !== false,
        businessType: asVertical(p.businessType),
        deliveryTime: p.deliveryTime || '',
        preparationTime: p.preparationTime || '',
        wholesalePrice: p.wholesalePrice ? parseFloat(p.wholesalePrice) : null,
        wholesaleMinQty: p.wholesaleMinQty || null,
        wholesaleTiers: Array.isArray(p.wholesaleTiers) ? (p.wholesaleTiers as Array<{ minQty: number; price: number }>) : [],
        options: optionsList,
        variants: variantsList,
      };
    });

    // 4. Déléguer l'import par lot à `importProductsBatchAction`
    return await importProductsBatchAction(targetStoreId, itemsToImport, {
      duplicateStrategy: options.duplicateStrategy,
      resetStock: !options.copyStock,
      forceOnlineStatus: options.forceOnlineStatus,
    });
  } catch (error: unknown) {
    console.error('Error transferring products between stores:', error);
    return {
      success: false,
      createdCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      totalProcessed: 0,
      errors: [error instanceof Error ? error.message : String(error)],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

