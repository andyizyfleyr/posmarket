-- Quota de téléchargements propre à un achat.
--
-- Le plafond vivait uniquement sur le produit : impossible d'accorder « 5
-- téléchargements de plus » à un acheteur précis sans changer la règle de tous
-- les autres. La valeur nulle conserve le comportement existant (celui du
-- produit).

ALTER TABLE digital_entitlements
  ADD COLUMN IF NOT EXISTS max_downloads integer;
