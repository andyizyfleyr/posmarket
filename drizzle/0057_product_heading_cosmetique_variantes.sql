-- Même correction que 0056, en tolérant les variantes d'écriture du titre :
-- espaces insécables ou multiples entre les mots, « VRAIMENT » absent, et
-- accent aigu composé (E + U+0301) au lieu du caractère « É » précomposé.
-- Une de ces variantes suffit à faire échouer un remplacement littéral, d'où
-- ce second passage, lui aussi idempotent.
UPDATE products
SET description = regexp_replace(
  description,
  'CE QUE CE PRODUIT FAIT[[:space:]]+(VRAIMENT[[:space:]]+)?EN[[:space:]]+COSM(E|É|É)TIQUE',
  'CE QUE CE PRODUIT FAIT',
  'gi'
)
WHERE description ~* 'CE QUE CE PRODUIT FAIT[[:space:]]+(VRAIMENT[[:space:]]+)?EN[[:space:]]+COSM(E|É|É)TIQUE';
