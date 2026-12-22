-- Raccourcit un titre de section présent sur plusieurs fiches produits :
-- « CE QUE CE PRODUIT FAIT VRAIMENT EN COSMÉTIQUE » → « CE QUE CE PRODUIT FAIT ».
--
-- La colonne `products.description` porte le texte lisible, suivi du JSON des
-- blocs éditoriaux (`posmarket-description-v1`) quand le vendeur a composé sa
-- fiche par blocs. Le titre figure dans les deux : on remplace donc dans la
-- colonne entière, ce qui couvre le texte comme le bloc `heading`.
--
-- Le remplacement est idempotent : une fois appliqué, le motif ne trouve plus
-- rien. La sonde de `scripts/apply-pending-migrations.mjs` s'appuie sur cette
-- absence pour considérer la migration comme faite aux builds suivants.
-- `updated_at` n'existe pas sur `products` : aucune date n'est touchée, donc
-- aucun classement (nouveautés, tri par date) n'est modifié.
UPDATE products
SET description = regexp_replace(
  description,
  'CE QUE CE PRODUIT FAIT( VRAIMENT)? EN COSM[EÉ]TIQUE',
  'CE QUE CE PRODUIT FAIT',
  'gi'
)
WHERE description ~* 'CE QUE CE PRODUIT FAIT( VRAIMENT)? EN COSM[EÉ]TIQUE';
