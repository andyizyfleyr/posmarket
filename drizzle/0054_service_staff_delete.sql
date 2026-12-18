-- Le collaborateur d'un rendez-vous peut être retiré sans emporter le
-- rendez-vous : `ON DELETE SET NULL` sans colonne effacerait aussi `store_id`,
-- qui est obligatoire, et la suppression échouerait. PostgreSQL 15+ permet de
-- nommer la seule colonne à remettre à zéro.
ALTER TABLE service_requests DROP CONSTRAINT IF EXISTS service_requests_staff_fk;
ALTER TABLE service_requests ADD CONSTRAINT service_requests_staff_fk
  FOREIGN KEY (staff_id, store_id) REFERENCES service_staff(id, store_id)
  ON DELETE SET NULL (staff_id);
