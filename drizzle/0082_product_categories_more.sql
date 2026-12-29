-- Trente rayons supplementaires, ajoutes a la taxonomie produit.
-- Meme source que src/constants.ts (CATEGORY_MAPPING) : les libelles, les slugs
-- et les categories parentes sont identiques au code. Idempotent : une base qui
-- a deja ces lignes n'est pas modifiee.

INSERT INTO "product_categories" (name, slug, business_type, position, parent_id)
SELECT v.name, v.slug, p.business_type, v.position, p.id
FROM (VALUES
    ('Flacons & Pots', 'flacons-pots', 44, 'Cosmétique & Emballage'),
    ('Étiquettes & Stickers', 'etiquettes-stickers', 45, 'Cosmétique & Emballage'),
    ('Sacs Kraft & Emballage', 'sacs-kraft-emballage', 46, 'Cosmétique & Emballage'),
    ('Accessoires Téléphone', 'accessoires-telephone', 47, 'Électronique & High-Tech'),
    ('Informatique', 'informatique', 48, 'Électronique & High-Tech'),
    ('Énergie & Solaire', 'energie-solaire', 49, 'Électronique & High-Tech'),
    ('Bijoux & Fantaisie', 'bijoux-fantaisie', 50, 'Mode & Accessoires'),
    ('Pagnes & Tissus', 'pagnes-tissus', 51, 'Mode & Accessoires'),
    ('Lunettes', 'lunettes', 52, 'Mode & Accessoires'),
    ('Produits Locaux', 'produits-locaux', 53, 'Épicerie & Supermarché'),
    ('Épices & Condiments', 'epices-condiments', 54, 'Épicerie & Supermarché'),
    ('Céréales & Légumineuses', 'cereales-legumineuses', 55, 'Épicerie & Supermarché'),
    ('Huiles & Corps Gras', 'huiles-corps-gras', 56, 'Épicerie & Supermarché'),
    ('Hygiène & Entretien', 'hygiene-entretien', 57, 'Épicerie & Supermarché'),
    ('Bébé & Couches', 'bebe-couches', 58, 'Épicerie & Supermarché'),
    ('Grillades & Braisés', 'grillades-braises', 59, 'Restauration & Livraison Rapide'),
    ('Poisson & Fruits de Mer', 'poisson-fruits-de-mer', 60, 'Restauration & Livraison Rapide'),
    ('Jus & Cocktails', 'jus-cocktails', 61, 'Restauration & Livraison Rapide'),
    ('Pâtisserie', 'patisserie', 62, 'Restauration & Livraison Rapide'),
    ('Cuisine & Vaisselle', 'cuisine-vaisselle', 63, 'Mobilier & Décoration'),
    ('Linge de Maison', 'linge-de-maison', 64, 'Mobilier & Décoration'),
    ('Soins Capillaires', 'soins-capillaires', 65, 'Beauté, Santé & Bien-être'),
    ('Parfums', 'parfums', 66, 'Beauté, Santé & Bien-être'),
    ('Compléments Alimentaires', 'complements-alimentaires', 67, 'Beauté, Santé & Bien-être'),
    ('Pièces Détachées', 'pieces-detachees', 68, 'Auto & Moto'),
    ('Lubrifiants & Huiles Moteur', 'lubrifiants-huiles-moteur', 69, 'Auto & Moto'),
    ('Équipement Sportif', 'equipement-sportif', 70, 'Sport & Loisirs'),
    ('Vélos & Trottinettes', 'velos-trottinettes', 71, 'Sport & Loisirs'),
    ('Peinture & Revêtement', 'peinture-revetement', 72, 'Bricolage & Jardin'),
    ('Fournitures Scolaires', 'fournitures-scolaires', 73, 'Livres & Papeterie')
) AS v(name, slug, position, parent_name)
JOIN "product_categories" p ON p.name = v.parent_name AND p.parent_id IS NULL
ON CONFLICT (name) DO NOTHING;
