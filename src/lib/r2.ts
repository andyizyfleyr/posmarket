import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

let _client: S3Client | null = null;

function getClient(): S3Client | null {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  if (!accountId || !accessKeyId || !secretAccessKey) return null;
  if (!_client) {
    _client = new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId, secretAccessKey },
    });
  }
  return _client;
}

export function isR2Configured(): boolean {
  return !!(
    process.env.CLOUDFLARE_ACCOUNT_ID &&
    process.env.R2_ACCESS_KEY_ID &&
    process.env.R2_SECRET_ACCESS_KEY &&
    (process.env.R2_PUBLIC_URL || process.env.R2_BUCKET)
  );
}

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
};

/**
 * Uploads a data URI to Cloudflare R2 and returns its public URL.
 * Returns null when R2 is not configured or the source is not a data URI.
 */
export async function uploadDataUriToR2(
  dataUri: string,
  folder: string
): Promise<string | null> {
  const client = getClient();
  const bucket = process.env.R2_BUCKET;
  const publicUrl = process.env.R2_PUBLIC_URL;
  if (!client || !bucket || !publicUrl) return null;

  const match = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/.exec(dataUri);
  if (!match) return null;

  const ext = EXT_BY_MIME[match[1]] || 'bin';
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.length === 0) return null;

  const key = `${folder}/${Date.now()}-${crypto.randomUUID()}.${ext}`;
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: bytes,
      ContentType: match[1],
      CacheControl: 'public, max-age=31536000, immutable',
    })
  );
  return `${publicUrl.replace(/\/$/, '')}/${key}`;
}

/* ── Produits digitaux ──────────────────────────────────────────────────────
 * Un fichier payant ne doit jamais être servi par l'URL publique du bucket :
 * il vit sous un préfixe `digital/` à clé aléatoire, et l'accès passe
 * exclusivement par une URL présignée de courte durée, émise après
 * vérification du droit d'achat.
 *
 * `R2_DIGITAL_BUCKET` permet d'isoler ces fichiers dans un bucket privé (sans
 * domaine public). À défaut, le bucket principal est utilisé : la clé reste
 * alors non devinable, mais le bucket doit être privé pour une étanchéité
 * totale.
 */

function digitalBucket(): string | null {
  return process.env.R2_DIGITAL_BUCKET || process.env.R2_BUCKET || null;
}

/** Supprime les caractères qui n'ont rien à faire dans une clé S3. */
export function sanitizeDigitalFileName(name: string): string {
  return (
    String(name || 'fichier')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9._-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^[-.]+|[-.]+$/g, '')
      .slice(0, 80) || 'fichier'
  );
}

/** Préfixe de clé d'un produit : `digital/{storeId}/{productId}/…`. */
export function digitalFilePrefix(storeId: string, productId: string): string {
  return `digital/${storeId}/${productId}/`;
}

/**
 * URL d'envoi direct navigateur → R2 (PUT), valable 10 minutes.
 * Le fichier ne transite donc pas par la fonction serverless : pas de limite
 * de 4,5 Mo et pas de facturation de bande passante.
 */
export async function createDigitalUploadUrl(
  key: string,
  contentType: string,
): Promise<string | null> {
  const client = getClient();
  const bucket = digitalBucket();
  if (!client || !bucket) return null;
  return getSignedUrl(
    client,
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      ContentType: contentType,
    }),
    { expiresIn: 600 },
  );
}

/**
 * URL de téléchargement présignée (5 minutes), avec le nom d'origine du
 * fichier en pièce jointe. `null` si R2 n'est pas configuré.
 */
export async function createDigitalDownloadUrl(
  key: string,
  fileName: string,
): Promise<string | null> {
  const client = getClient();
  const bucket = digitalBucket();
  if (!client || !bucket) return null;
  const safeName = sanitizeDigitalFileName(fileName);
  return getSignedUrl(
    client,
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      ResponseContentDisposition: `attachment; filename="${safeName}"`,
    }),
    { expiresIn: 300 },
  );
}

/* ── Visuels produits ───────────────────────────────────────────────────────
 * Les photos partaient jusqu'ici en data-URI dans l'appel de l'action
 * « enregistrer le produit ». Or une fonction serverless accepte ~4,5 Mo de
 * corps : deux ou trois photos suffisaient à faire échouer l'envoi, et le
 * navigateur ne recevait qu'une erreur React illisible. Le navigateur dépose
 * donc désormais l'image directement dans R2 (PUT présigné) et n'envoie plus
 * que son URL.
 */

/** Préfixe public d'un visuel de boutique : `products/…`. */
export function productImageKey(fileName: string): string {
  const ext = (/\.[a-z0-9]{2,5}$/i.exec(fileName || '')?.[0] ?? '.webp').toLowerCase();
  return `products/${Date.now()}-${crypto.randomUUID()}${ext}`;
}

/**
 * URL d'envoi direct navigateur → R2 pour un visuel, valable 10 minutes, plus
 * l'URL publique finale. `null` si R2 n'est pas configuré (le client retombe
 * alors sur le data-URI historique).
 */
export async function createImageUploadUrl(
  key: string,
  contentType: string,
): Promise<{ uploadUrl: string; publicUrl: string } | null> {
  const client = getClient();
  const bucket = process.env.R2_BUCKET;
  const publicUrl = process.env.R2_PUBLIC_URL;
  if (!client || !bucket || !publicUrl) return null;
  try {
    const uploadUrl = await getSignedUrl(
      client,
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        ContentType: contentType,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
      { expiresIn: 600 },
    );
    return { uploadUrl, publicUrl: `${publicUrl.replace(/\/$/, '')}/${key}` };
  } catch {
    return null;
  }
}

/**
 * Dépose un visuel depuis le serveur (repli quand le navigateur ne peut pas
 * joindre R2 directement). Renvoie l'URL publique, `null` si non configuré.
 */
export async function uploadProductImageBytes(
  bytes: Buffer,
  contentType: string,
): Promise<string | null> {
  const client = getClient();
  const bucket = process.env.R2_BUCKET;
  const publicUrl = process.env.R2_PUBLIC_URL;
  if (!client || !bucket || !publicUrl || bytes.length === 0) return null;
  const ext = EXT_BY_MIME[contentType] || (contentType === 'image/webp' ? 'webp' : 'bin');
  const key = `products/${Date.now()}-${crypto.randomUUID()}.${ext}`;
  try {
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: bytes,
        ContentType: contentType,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
    return `${publicUrl.replace(/\/$/, '')}/${key}`;
  } catch {
    return null;
  }
}

/** Le fichier existe-t-il vraiment dans le bucket ? */
/**
 * Dépose un fichier numérique depuis le serveur.
 *
 * Repli utilisé quand le navigateur ne peut pas joindre R2 directement (règle
 * CORS absente sur le bucket). Limité à la taille d'un corps de fonction
 * serverless : au-delà, l'envoi direct reste la seule voie.
 */
export async function uploadDigitalBytes(
  key: string,
  contentType: string,
  bytes: Buffer,
): Promise<boolean> {
  const client = getClient();
  const bucket = digitalBucket();
  if (!client || !bucket || bytes.length === 0) return false;
  try {
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: bytes,
        ContentType: contentType || 'application/octet-stream',
      }),
    );
    return true;
  } catch (error) {
    console.error('[r2] dépôt serveur du fichier numérique impossible', error);
    return false;
  }
}

/** Marqueur d'un fichier découpé en morceaux : `.../part-0001`. */
export const DIGITAL_PART_KEY_RE = /\/part-\d+$/

/**
 * Liste les morceaux d'un fichier découpé, dans l'ordre.
 *
 * Un fichier trop lourd ne peut pas être déposé par le navigateur quand le
 * bucket refuse le CORS, ni passer par une fonction serverless (4,5 Mo). Il est
 * donc envoyé morceau par morceau ; le téléchargement les recolle à la volée.
 */
export async function listDigitalPartKeys(prefix: string): Promise<string[]> {
  const client = getClient();
  const bucket = digitalBucket();
  if (!client || !bucket) return [];
  try {
    const listed = await client.send(
      new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, MaxKeys: 1000 }),
    );
    return (listed.Contents || [])
      .map((item) => item.Key || '')
      .filter((key) => DIGITAL_PART_KEY_RE.test(key))
      .sort();
  } catch (error) {
    console.error('[r2] liste des morceaux impossible', error);
    return [];
  }
}

/** Corps d'un objet (flux), pour recoller les morceaux à la volée. */
export async function getDigitalObjectBody(
  key: string,
): Promise<AsyncIterable<Uint8Array> | null> {
  const client = getClient();
  const bucket = digitalBucket();
  if (!client || !bucket) return null;
  try {
    const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    const body = object.Body as unknown as AsyncIterable<Uint8Array> | undefined;
    return body ?? null;
  } catch (error) {
    console.error('[r2] lecture d’un morceau impossible', error);
    return null;
  }
}

/**
 * Taille et type d'un objet, sans le télécharger.
 *
 * Sert à annoncer `content-length` sur le flux de la page de téléchargement :
 * sans cette valeur, l'acheteur ne verrait qu'une barre indéterminée et ne
 * saurait pas si le transfert avance.
 */
export async function getDigitalObjectInfo(
  key: string,
): Promise<{ size: number; contentType: string | null } | null> {
  const client = getClient();
  const bucket = digitalBucket();
  if (!client || !bucket) return null;
  try {
    const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return {
      size: Number(head.ContentLength) || 0,
      contentType: head.ContentType || null,
    };
  } catch (error) {
    console.error('[r2] entête d’un objet impossible', error);
    return null;
  }
}

export async function digitalObjectExists(key: string): Promise<boolean> {
  const client = getClient();
  const bucket = digitalBucket();
  if (!client || !bucket) return false;
  try {
    await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return true;
  } catch {
    return false;
  }
}
