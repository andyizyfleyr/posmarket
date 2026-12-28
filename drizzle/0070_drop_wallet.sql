-- Suppression du portefeuille (décision du 16/12/2026).
--
-- La fonctionnalité est retirée du produit : pages, actions, automatismes et
-- tables. Ce fichier ne touche à rien d'autre — ni les commandes, ni les
-- paiements, ni les boutiques.
--
-- Ordre imposé par les dépendances : les tables filles d'abord, puis les
-- comptes. `IF EXISTS` rend le script rejouable sans erreur, et `CASCADE`
-- couvre les index partiels et les contraintes qui les référencent.
DROP TABLE IF EXISTS "voucher_uses" CASCADE;
DROP TABLE IF EXISTS "refund_requests" CASCADE;
DROP TABLE IF EXISTS "wallet_payouts" CASCADE;
DROP TABLE IF EXISTS "wallet_destinations" CASCADE;
DROP TABLE IF EXISTS "wallet_entries" CASCADE;
DROP TABLE IF EXISTS "wallet_accounts" CASCADE;
DROP TABLE IF EXISTS "vouchers" CASCADE;

-- Les réglages de mode d'encaissement éventuellement écrits dans
-- `stores.settings` sont retirés : plus aucun écran ne les lit.
UPDATE "stores"
   SET "settings" = "settings" - 'walletMode'
 WHERE "settings" ? 'walletMode';
