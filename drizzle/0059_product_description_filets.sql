-- Filets décoratifs dans les descriptions produits.
--
-- Les vendeurs tapent parfois une ligne entière de « ━ », de tirets, d'égales
-- ou d'étoiles pour séparer deux parties de leur fiche :
--
--   ━━━━━━━━━━━━━━━━━━━━
--
-- À l'écran, cette ligne s'affichait comme un gros trait noir en travers de la
-- description. On la supprime des données, en même temps que le rendu apprend à
-- l'ignorer (les deux protections sont indépendantes).
--
-- Le motif ne retient que les lignes composées UNIQUEMENT de ces caractères :
-- une puce « - Dosage… » ou un titre « 01 » ne sont jamais touchés.

UPDATE products
SET description = regexp_replace(
      description,
      '^[ \t]*[-–—=~*#|+_.━─═▬▁▂▃▄▅▆▇█■□▪▫●•·]{3,}[ \t]*$',
      '',
      'gn'
    )
WHERE description ~ '^[ \t]*[-–—=~*#|+_.━─═▬▁▂▃▄▅▆▇█■□▪▫●•·]{3,}[ \t]*$';
