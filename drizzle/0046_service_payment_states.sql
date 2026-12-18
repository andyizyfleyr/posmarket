-- Deux états manquaient, et ils bloquaient des cas réels :
--
--   - `failed` : FedaPay a refusé la création (4xx). Aucune transaction
--     n'existe côté fournisseur, un nouvel essai est donc légitime.
--   - `cancelled` : la demande a été annulée alors qu'un paiement était
--     ouvert. Le lien de paiement ne doit plus être remis au client, mais un
--     encaissement tardif reste possible et doit pouvoir être enregistré.
ALTER TABLE service_payments DROP CONSTRAINT IF EXISTS service_payments_status_check;
ALTER TABLE service_payments DROP CONSTRAINT IF EXISTS service_payments_check;

ALTER TABLE service_payments ADD CONSTRAINT service_payments_status_check
  CHECK (status IN ('creating', 'pending', 'paid', 'failed', 'cancelled'));

-- Une ligne payée porte toujours sa transaction et sa date d'encaissement ;
-- les autres états n'en portent jamais. `creating` reste sans identifiant :
-- c'est justement le verrou anti-double débit quand la réponse est ambiguë.
ALTER TABLE service_payments ADD CONSTRAINT service_payments_check
  CHECK (
    (status = 'paid' AND provider_transaction_id IS NOT NULL AND paid_at IS NOT NULL)
    OR (status <> 'paid' AND paid_at IS NULL)
  );
