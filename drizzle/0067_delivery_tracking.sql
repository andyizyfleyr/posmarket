-- Livraison — lien de suivi public et durable.
--
-- Chaque commande reçoit un jeton opaque (`tracking_token`) qui sert d'URL
-- publique : `/suivi/<jeton>`. Il ne donne accès qu'à l'avancement de LA
-- commande (jamais au téléphone, ni à la rue exacte), il n'est pas devinable,
-- et il survit à la connexion ou à la déconnexion de l'acheteur : c'est ce qui
-- permet d'envoyer le lien par WhatsApp ou par e-mail.
--
-- Les commandes antérieures sont complétées immédiatement : un lien de suivi
-- doit exister pour tout le monde, pas seulement pour les nouvelles ventes.

ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_token text;

UPDATE orders
   SET tracking_token = replace(gen_random_uuid()::text, '-', '')
 WHERE tracking_token IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS orders_tracking_token_key
  ON orders (tracking_token)
  WHERE tracking_token IS NOT NULL;
