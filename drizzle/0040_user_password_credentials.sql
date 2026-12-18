-- Préparation de la transition : les mots de passe restent séparés des profils
-- et aucun compte existant n'est modifié. Aucun accès actuel n'est désactivé.
CREATE TABLE IF NOT EXISTS "user_password_credentials" (
  "user_id" uuid PRIMARY KEY REFERENCES "profiles"("id") ON DELETE CASCADE,
  "password_hash" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
