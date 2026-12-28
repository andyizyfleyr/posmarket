-- Anti-doublon des envois : une clé d'idempotence par message.
--
-- Constat de départ : `checkSubscriptionExpirations()` n'avait aucun marqueur,
-- donc « votre abonnement expire bientôt » partait chaque matin pendant sept
-- jours, puis « votre abonnement a expiré » chaque matin indéfiniment. Le
-- dédoublonnage existant cherchait un texte dans `params` (`LIKE '%marqueur%'`),
-- ce qui ne résiste ni à un appelant qui oublie le marqueur, ni à un canal qui
-- ne stocke pas les mêmes paramètres.
--
-- La clé est calculée par `notify()` (événement + destinataire + objet daté) et
-- l'index unique partiel fait le reste : un second envoi du même message est
-- refusé par la base, pas par la discipline du code appelant.
--
-- Idempotent : rejouer la migration ne casse rien.

ALTER TABLE "notification_outbox" ADD COLUMN IF NOT EXISTS "dedupe_key" text;

-- Index unique simple : Postgres ne compare pas les NULL entre eux, donc les
-- lignes sans clé restent libres, et `ON CONFLICT (dedupe_key)` reste inférable
-- (un index partiel ne le serait pas).
CREATE UNIQUE INDEX IF NOT EXISTS "notification_outbox_dedupe_key_key"
  ON "notification_outbox" ("dedupe_key");
