-- Livraison numérique : expiration, révocation, preuve d'envoi.
--
-- Un droit de téléchargement peut désormais être daté (`expires_at`), révoqué
-- sans perdre la trace de la vente (`revoked_at`) et savoir si l'e-mail
-- « vos fichiers sont prêts » a déjà été envoyé (`access_email_sent_at`), pour
-- qu'un webhook de paiement rejoué n'en envoie pas un second.
--
-- Le produit porte aussi les métadonnées vendues avec le fichier : licence,
-- version et nombre de téléchargements autorisés.

ALTER TABLE digital_entitlements
  ADD COLUMN IF NOT EXISTS expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS revoked_at timestamptz,
  ADD COLUMN IF NOT EXISTS access_email_sent_at timestamptz;

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS digital_license text,
  ADD COLUMN IF NOT EXISTS digital_version text,
  ADD COLUMN IF NOT EXISTS digital_max_downloads integer;
