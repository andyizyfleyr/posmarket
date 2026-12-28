-- Livreur affecté à une livraison (flotte, étape 1).
--
-- Aujourd'hui le vendeur livre lui-même ou confie le colis à un coursier de son
-- choix : il a besoin d'inscrire QUI part avec le colis, pour que l'acheteur
-- voie un nom et un numéro sur sa page de suivi, et pour retrouver la personne
-- en cas de litige. Ces deux colonnes sont volontairement du texte libre :
-- aucune inscription de coursier n'est exigée en V1. Quand la flotte PosMarket
-- existera, `courier_id` pointera vers une table de comptes et ces colonnes
-- resteront le libellé figé au moment de la remise.
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "delivery_courier_name" text;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "delivery_courier_phone" text;
