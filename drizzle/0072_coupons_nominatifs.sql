-- Coupons nominatifs — correctif de sécurité du marketing.
--
-- Constat : un coupon de parrainage ou de remerciement était un code unique
-- mais **partageable** : recopié une fois, il servait à n'importe qui. On lie
-- désormais le coupon à un client (téléphone ou compte), on peut le rendre
-- nominatif, à usage unique, avec un panier minimum et une origine traçable.
--
-- Aucune colonne existante n'est modifiée : les coupons créés par le vendeur
-- dans l'onglet Promotions restent exactement ce qu'ils étaient (owner_phone
-- NULL = utilisable par tous, comportement historique).

ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "owner_phone" text;
ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "owner_user_id" uuid;
-- Un coupon nominatif ne sert qu'une fois (parrainage, avis, VIP).
ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "single_use" boolean NOT NULL DEFAULT false;
ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "used_count" integer NOT NULL DEFAULT 0;
-- 0 = pas de limite connue ; single_use force max_uses = 1 côté serveur.
ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "max_uses" integer NOT NULL DEFAULT 0;
-- Panier minimum pour éviter le coupon qui vide une commande à 500 F.
ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "min_order" bigint NOT NULL DEFAULT 0;
-- Origine (« referral », « reviews », « vip », « reactivation ») et libellé lisible.
ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "system" text;
ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "label" text;

CREATE INDEX IF NOT EXISTS "coupons_owner_phone_idx" ON "coupons" ("store_id", "owner_phone");
