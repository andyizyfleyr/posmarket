-- Troisième passage, volontairement tolérant : les deux précédents exigeaient
-- des espaces et un « É » ordinaires. Si le titre a été collé depuis un
-- document contenant un espace insécable, un trait d'union conditionnel ou un
-- caractère de largeur nulle, ils ne trouvaient rien — et la sonde les
-- déclarait pourtant « appliquées ». Ici chaque séparateur est remplacé par
-- `.` (n'importe quel caractère, sauf un retour à la ligne), ce qui couvre
-- toutes ces variantes. Le motif reste assez long pour ne rien toucher
-- d'autre : il ne s'applique qu'aux fiches contenant cette phrase entière.
UPDATE products
SET description = regexp_replace(
  description,
  'CE.QUE.CE.PRODUIT.FAIT(.VRAIMENT)?.EN.COSM.TIQUE',
  'CE QUE CE PRODUIT FAIT',
  'gi'
)
WHERE description ~* 'CE.QUE.CE.PRODUIT.FAIT(.VRAIMENT)?.EN.COSM.TIQUE';
