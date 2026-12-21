-- Retrait complet du type de boutique « service ».
--
-- Le produit ne propose plus l'onglet Prestations : les écrans, les actions, les
-- crons et le webhook FedaPay correspondants ont été supprimés du code. Ce
-- fichier retire la contrepartie en base — les tables, puis la boutique.
--
-- L'ordre compte : les tables de la fonctionnalité se référencent entre elles en
-- RESTRICT (une demande référence sa prestation, ses événements, ses paiements).
-- Les supprimer ligne à ligne depuis `stores` ne converge pas — une table enfant
-- sans `store_id` bloque son parent pour toujours. On supprime donc d'abord les
-- tables, ce qui fait disparaître toutes leurs clés étrangères, puis on nettoie
-- ce qui rattache encore la boutique au reste du schéma.

-- 1. Le déclencheur d'agenda et sa fonction.
DO $$
BEGIN
  IF to_regclass('service_requests') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS service_reservation_sync ON service_requests;
  END IF;
END $$;
DROP FUNCTION IF EXISTS sync_service_reserved_minutes() CASCADE;

-- 2. Les tables de la fonctionnalité, des enfants vers les parents.
DROP TABLE IF EXISTS service_reminders CASCADE;
DROP TABLE IF EXISTS service_reviews CASCADE;
DROP TABLE IF EXISTS service_time_off CASCADE;
DROP TABLE IF EXISTS service_availability CASCADE;
DROP TABLE IF EXISTS service_staff CASCADE;
DROP TABLE IF EXISTS service_reserved_minutes CASCADE;
DROP TABLE IF EXISTS service_dispute_resolutions CASCADE;
DROP TABLE IF EXISTS service_request_events CASCADE;
DROP TABLE IF EXISTS service_payments CASCADE;
DROP TABLE IF EXISTS service_requests CASCADE;
DROP TABLE IF EXISTS service_offerings CASCADE;

-- 3. La boutique de type `service` et ce qui la référence encore.
DO $$
DECLARE
  target uuid;
  fk record;
  pass integer;
  removed integer;
  total integer;
BEGIN
  FOR target IN SELECT id FROM stores WHERE business_type = 'service' LOOP
    -- Chaque table qui pointe vers `stores`, quel que soit son nom : une liste
    -- écrite à la main serait périmée dès la prochaine table ajoutée. L'ordre
    -- des contraintes est arbitraire, on repasse donc jusqu'à ce qu'un passage
    -- ne supprime plus rien. Les contraintes RESTRICT lèvent 23001 (et non
    -- 23503) : un passage bloqué est ignoré, le suivant aura supprimé l'enfant
    -- qui le gênait.
    FOR pass IN 1..10 LOOP
      total := 0;
      FOR fk IN
        SELECT c.conrelid::regclass AS tbl, a.attname AS col
        FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
        WHERE c.contype = 'f'
          AND c.confrelid = 'stores'::regclass
          AND array_length(c.conkey, 1) = 1
      LOOP
        BEGIN
          EXECUTE format('DELETE FROM %s WHERE %I = $1', fk.tbl, fk.col) USING target;
          GET DIAGNOSTICS removed = ROW_COUNT;
          total := total + removed;
        EXCEPTION
          WHEN foreign_key_violation OR restrict_violation THEN
            NULL;
        END;
      END LOOP;
      EXIT WHEN total = 0;
    END LOOP;
    DELETE FROM stores WHERE id = target;
  END LOOP;
END $$;
