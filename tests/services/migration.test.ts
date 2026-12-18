import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('migration services : cohérence des prix, isolation boutique et historique conservé', async () => {
  const db = new PGlite();
  try {
    await db.exec('CREATE TABLE stores (id uuid PRIMARY KEY); CREATE TABLE profiles (id uuid PRIMARY KEY); CREATE TABLE admin_users (id uuid PRIMARY KEY);');
    const migration = await readFile('drizzle/0041_service_requests.sql', 'utf8');
    await db.exec(migration);
    await db.exec(migration);
    const disputeMigration = await readFile('drizzle/0042_service_dispute_reason.sql', 'utf8');
    await db.exec(disputeMigration);
    await db.exec(disputeMigration);
    const slotsMigration = await readFile('drizzle/0043_service_booking_slots.sql', 'utf8');
    await db.exec(slotsMigration);
    await db.exec(slotsMigration);
    const resolutionsMigration = await readFile('drizzle/0044_service_dispute_resolutions.sql', 'utf8');
    await db.exec(resolutionsMigration);
    await db.exec(resolutionsMigration);
    const paymentsMigration = await readFile('drizzle/0045_service_payments.sql', 'utf8');
    await db.exec(paymentsMigration);
    await db.exec(paymentsMigration);
    await db.exec(`INSERT INTO stores VALUES ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222'); INSERT INTO profiles VALUES ('33333333-3333-4333-8333-333333333333');`);
    const base = `INSERT INTO service_offerings (id,store_id,name,description,included,duration_minutes,booking_mode,venue,price_type,price_xof,cancellation_policy) VALUES ('44444444-4444-4444-8444-444444444444','11111111-1111-4111-8111-111111111111','Coupe','Coupe','Service',30,'request','provider','fixed',5000,'24 h')`;
    await db.exec(base);
    await assert.rejects(db.exec(base.replace('44444444-4444-4444-8444-444444444444','55555555-5555-4555-8555-555555555555').replace("'fixed',5000", "'quote',5000")));
    const insert = `INSERT INTO service_requests (store_id,service_id,customer_id,snapshot) VALUES ('11111111-1111-4111-8111-111111111111','44444444-4444-4444-8444-444444444444','33333333-3333-4333-8333-333333333333','{}')`;
    await assert.rejects(db.exec(insert.replace('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222')));
    await db.exec(insert);
    await assert.rejects(db.exec(`INSERT INTO service_request_events (request_id,actor_id,to_status,reason) SELECT id,'33333333-3333-4333-8333-333333333333','disputed','court' FROM service_requests`));
    await db.exec(`INSERT INTO service_request_events (request_id,actor_id,to_status,reason) SELECT id,'33333333-3333-4333-8333-333333333333','disputed','Prestation non réalisée' FROM service_requests`);
    await assert.rejects(db.exec(`DELETE FROM service_offerings WHERE id='44444444-4444-4444-8444-444444444444'`));
    await assert.rejects(db.exec(`UPDATE service_requests SET status='paid'`));
    await db.exec(`UPDATE service_requests SET requested_at='2099-01-01T10:00:00Z', snapshot='{"durationMinutes":60}'`);
    await db.exec(insert);
    await db.exec(`UPDATE service_requests SET requested_at='2099-01-01T10:30:00Z', snapshot='{"durationMinutes":60}' WHERE requested_at IS NULL`);
    await db.exec(`UPDATE service_requests SET status='confirmed' WHERE requested_at='2099-01-01T10:00:00Z'`);
    await assert.rejects(db.exec(`UPDATE service_requests SET status='confirmed' WHERE requested_at='2099-01-01T10:30:00Z'`));
    const pending = await db.query<{status: string}>(`SELECT status FROM service_requests WHERE requested_at='2099-01-01T10:30:00Z'`);
    assert.equal(pending.rows[0].status, 'pending');
    await db.exec(`UPDATE service_requests SET status='cancelled_by_client' WHERE requested_at='2099-01-01T10:00:00Z'`);
    await db.exec(`UPDATE service_requests SET status='confirmed' WHERE requested_at='2099-01-01T10:30:00Z'`);
    await db.exec(`INSERT INTO service_payments(request_id,store_id,amount_xof,environment,credential_fingerprint)
      SELECT id,store_id,5000,'sandbox',repeat('a',64) FROM service_requests WHERE requested_at='2099-01-01T10:30:00Z'`);
    await assert.rejects(db.exec(`INSERT INTO service_payments(request_id,store_id,amount_xof,environment,credential_fingerprint)
      SELECT id,store_id,5000,'sandbox',repeat('a',64) FROM service_requests WHERE requested_at='2099-01-01T10:30:00Z'`));
    await assert.rejects(db.exec(`UPDATE service_payments SET status='paid'`));
    await db.exec(`UPDATE service_payments SET status='pending',provider_transaction_id='123'`);
    await db.exec(`UPDATE service_payments SET status='paid',paid_at=now()`);

    // 0046 : un refus fournisseur et une annulation doivent être enregistrables
    // sans jamais perdre la trace d'un encaissement.
    const statesMigration = await readFile('drizzle/0046_service_payment_states.sql', 'utf8');
    await db.exec(statesMigration);
    await db.exec(statesMigration);
    await db.exec(`DELETE FROM service_payments`);
    const insertPayment = (status: string, tx: string, paid: string) => db.exec(`INSERT INTO service_payments(request_id,store_id,amount_xof,environment,credential_fingerprint,status,provider_transaction_id,paid_at)
      SELECT id,store_id,5000,'sandbox',repeat('a',64),'${status}',${tx},${paid} FROM service_requests WHERE requested_at='2099-01-01T10:30:00Z'`);
    await insertPayment('failed', 'NULL', 'NULL');
    await db.exec(`DELETE FROM service_payments`);
    await insertPayment('creating', 'NULL', 'NULL');
    await db.exec(`DELETE FROM service_payments`);
    await insertPayment('cancelled', "'123'", 'NULL');
    await db.exec(`DELETE FROM service_payments`);
    await assert.rejects(insertPayment('paid', "'123'", 'NULL'));
    await db.exec(`DELETE FROM service_payments`);
    await assert.rejects(insertPayment('inconnu', 'NULL', 'NULL'));
    await insertPayment('paid', "'123'", 'now()');

    // 0047 : contre-proposition, motif d'annulation, nature des événements et
    // rappels idempotents. Rejouée deux fois comme les précédentes.
    const workflowMigration = await readFile('drizzle/0047_service_request_workflow.sql', 'utf8');
    await db.exec(workflowMigration);
    await db.exec(workflowMigration);

    // Un motif trop court est refusé, un motif lisible est conservé.
    await assert.rejects(db.exec(`UPDATE service_requests SET cancellation_reason='non'`));
    await db.exec(`UPDATE service_requests SET cancellation_reason='Empêchement du prestataire'`);

    // Une date proposée ne peut pas précéder la création de la demande.
    await assert.rejects(db.exec(`UPDATE service_requests SET proposed_at=created_at - interval '1 minute'`));
    await db.exec(`UPDATE service_requests SET proposed_at=now() + interval '2 days'`);

    // La nature d'un événement reste dans une liste fermée.
    await assert.rejects(
      db.exec(
        `INSERT INTO service_request_events (request_id,actor_id,to_status,reason,kind)
         SELECT id,'33333333-3333-4333-8333-333333333333','pending','Motif suffisamment long','inconnu' FROM service_requests LIMIT 1`,
      ),
    );
    await db.exec(
      `INSERT INTO service_request_events (request_id,actor_id,to_status,reason,kind)
       SELECT id,'33333333-3333-4333-8333-333333333333','pending','Nouvelle date proposée : demain','proposal' FROM service_requests LIMIT 1`,
    );

    // Un seul rappel par demande, garanti par la clé primaire.
    await db.exec(`INSERT INTO service_reminders(request_id) SELECT id FROM service_requests LIMIT 1`);
    await assert.rejects(db.exec(`INSERT INTO service_reminders(request_id) SELECT id FROM service_requests LIMIT 1`));

    // 0048 : horaires hebdomadaires et absences. Une plage trop courte ou
    // inversée est refusée, et relancer la migration ne casse rien.
    const availabilityMigration = await readFile('drizzle/0048_service_availability.sql', 'utf8');
    await db.exec(availabilityMigration);
    await db.exec(availabilityMigration);
    await db.exec(`INSERT INTO service_availability(store_id,weekday,start_minute,end_minute,buffer_minutes)
      VALUES ('11111111-1111-4111-8111-111111111111',2,540,720,30)`);
    await assert.rejects(db.exec(`INSERT INTO service_availability(store_id,weekday,start_minute,end_minute)
      VALUES ('11111111-1111-4111-8111-111111111111',3,720,600)`));
    await assert.rejects(db.exec(`INSERT INTO service_availability(store_id,weekday,start_minute,end_minute)
      VALUES ('11111111-1111-4111-8111-111111111111',7,540,720)`));
    await assert.rejects(db.exec(`INSERT INTO service_time_off(store_id,starts_at,ends_at)
      VALUES ('11111111-1111-4111-8111-111111111111','2027-01-02T10:00:00Z','2027-01-02T09:00:00Z')`));
    await db.exec(`INSERT INTO service_time_off(store_id,starts_at,ends_at,reason)
      VALUES ('11111111-1111-4111-8111-111111111111','2027-01-02T08:00:00Z','2027-01-02T17:00:00Z','Congé')`);

    // 0049 : un avis par demande, note bornée, réponse et date de réponse liées.
    const reviewsMigration = await readFile('drizzle/0049_service_reviews.sql', 'utf8');
    await db.exec(reviewsMigration);
    await db.exec(reviewsMigration);
    const insertReview = (rating: number, reply: string, repliedAt: string) => db.exec(
      `INSERT INTO service_reviews(request_id,store_id,customer_id,rating,comment,provider_reply,replied_at)
       SELECT id,store_id,customer_id,${rating},'Prestation conforme',${reply},${repliedAt}
       FROM service_requests ORDER BY created_at LIMIT 1`,
    );
    await assert.rejects(insertReview(6, 'NULL', 'NULL'));
    await assert.rejects(insertReview(5, "'Merci'", 'NULL'));
    await insertReview(5, 'NULL', 'NULL');
    await assert.rejects(insertReview(4, 'NULL', 'NULL'));
    await db.exec(`UPDATE service_reviews SET provider_reply='Merci pour ce retour', replied_at=now()`);

    // 0050 : la description riche est facultative et ne remplace jamais le
    // texte lisible par les anciens clients.
    const richMigration = await readFile('drizzle/0050_service_description_rich.sql', 'utf8');
    await db.exec(richMigration);
    await db.exec(richMigration);
    await db.exec(`UPDATE service_offerings SET description_rich='blocs encodés'`);
    const rich = await db.query<{ description_rich: string | null; description: string }>(
      `SELECT description_rich, description FROM service_offerings LIMIT 1`,
    );
    assert.equal(rich.rows[0].description_rich, 'blocs encodés');
    assert.equal(rich.rows[0].description, 'Coupe');

    // 0051 : le suivi des transactions ouvertes. Les compteurs restent bornés
    // et la colonne d'escalade n'efface jamais l'état du paiement.
    const trackingMigration = await readFile('drizzle/0051_service_payments_tracking.sql', 'utf8');
    await db.exec(trackingMigration);
    await db.exec(trackingMigration);
    await db.exec(`UPDATE service_payments SET check_attempts=3, last_checked_at=now()`);
    const tracked = await db.query<{ check_attempts: number; escalated_at: string | null; status: string }>(
      `SELECT check_attempts, escalated_at, status FROM service_payments LIMIT 1`,
    );
    assert.equal(tracked.rows[0].check_attempts, 3);
    assert.equal(tracked.rows[0].escalated_at, null);
    assert.equal(tracked.rows[0].status, 'paid');
    await assert.rejects(db.exec(`UPDATE service_payments SET check_attempts=-1`));

    // 0052 : image, catégorie et acompte d'une prestation.
    await db.exec('CREATE TABLE product_categories (id uuid PRIMARY KEY);');
    const catalogMigration = await readFile('drizzle/0052_service_offerings_catalog.sql', 'utf8');
    await db.exec(catalogMigration);
    await db.exec(catalogMigration);
    await assert.rejects(db.exec(`UPDATE service_offerings SET deposit_pct=0`));
    await assert.rejects(db.exec(`UPDATE service_offerings SET deposit_pct=101`));
    await assert.rejects(db.exec(`UPDATE service_offerings SET image_url='http://exemple.test/a.png'`));
    await db.exec(`UPDATE service_offerings SET deposit_pct=30, image_url='https://exemple.test/a.png'`);
    await assert.rejects(
      db.exec(`UPDATE service_offerings SET category_id='99999999-9999-4999-8999-999999999999'`),
    );
    await db.exec(`INSERT INTO product_categories VALUES ('66666666-6666-4666-8666-666666666666')`);
    await db.exec(`UPDATE service_offerings SET category_id='66666666-6666-4666-8666-666666666666'`);
    const catalog = await db.query<{ deposit_pct: number; image_url: string; category_id: string }>(
      `SELECT deposit_pct, image_url, category_id FROM service_offerings LIMIT 1`,
    );
    assert.equal(catalog.rows[0].deposit_pct, 30);
    assert.equal(catalog.rows[0].image_url, 'https://exemple.test/a.png');
    assert.equal(catalog.rows[0].category_id, '66666666-6666-4666-8666-666666666666');

    // 0053 : collaborateurs et agenda par ressource. Deux collaborateurs
    // peuvent tenir le même horaire, un seul ne peut pas le tenir deux fois.
    const staffMigration = await readFile('drizzle/0053_service_staff.sql', 'utf8');
    await db.exec(staffMigration);
    await db.exec(staffMigration);
    await db.exec(`INSERT INTO service_staff(id,store_id,name) VALUES
      ('77777777-7777-4777-8777-777777777777','11111111-1111-4111-8111-111111111111','Awa'),
      ('88888888-8888-4888-8888-888888888888','11111111-1111-4111-8111-111111111111','Koffi')`);
    await assert.rejects(db.exec(`INSERT INTO service_staff(store_id,name) VALUES ('11111111-1111-4111-8111-111111111111','   ')`));
    // Un collaborateur d'une autre boutique ne peut pas être assigné : la clé
    // étrangère composite (staff_id, store_id) le refuse.
    await db.exec(`INSERT INTO service_staff(id,store_id,name)
      VALUES ('99999999-9999-4999-8999-999999999999','22222222-2222-4222-8222-222222222222','Autre')`);
    await assert.rejects(
      db.exec(`UPDATE service_requests SET staff_id='99999999-9999-4999-8999-999999999999'`),
    );
    await db.exec(`UPDATE service_requests SET staff_id='88888888-8888-4888-8888-888888888888'`);
    await db.exec(`INSERT INTO service_reserved_minutes(store_id,request_id,minute_at,staff_id)
      SELECT store_id,id,'2099-02-01T09:00:00Z','77777777-7777-4777-8777-777777777777' FROM service_requests LIMIT 1`);
    await db.exec(`INSERT INTO service_reserved_minutes(store_id,request_id,minute_at,staff_id)
      SELECT store_id,id,'2099-02-01T09:00:00Z','88888888-8888-4888-8888-888888888888' FROM service_requests LIMIT 1`);
    await assert.rejects(db.exec(`INSERT INTO service_reserved_minutes(store_id,request_id,minute_at,staff_id)
      SELECT store_id,id,'2099-02-01T09:00:00Z','77777777-7777-4777-8777-777777777777' FROM service_requests LIMIT 1`));
    // 0054 : retirer un collaborateur ne supprime pas le rendez-vous.
    const staffDeleteMigration = await readFile('drizzle/0054_service_staff_delete.sql', 'utf8');
    await db.exec(staffDeleteMigration);
    await db.exec(staffDeleteMigration);
    await db.exec(`UPDATE service_requests SET staff_id='88888888-8888-4888-8888-888888888888'`);
    await db.exec(`DELETE FROM service_staff WHERE id='88888888-8888-4888-8888-888888888888'`);
    const kept = await db.query<{ staff_id: string | null; store_id: string }>(
      `SELECT staff_id, store_id FROM service_requests WHERE store_id='11111111-1111-4111-8111-111111111111' LIMIT 1`,
    );
    assert.equal(kept.rows[0].staff_id, null);
    assert.equal(kept.rows[0].store_id, '11111111-1111-4111-8111-111111111111');

    // Sans collaborateur, l'unicité porte sur la boutique entière.
    await db.exec(`INSERT INTO service_reserved_minutes(store_id,request_id,minute_at)
      SELECT store_id,id,'2099-03-01T09:00:00Z' FROM service_requests LIMIT 1`);
    await assert.rejects(db.exec(`INSERT INTO service_reserved_minutes(store_id,request_id,minute_at)
      SELECT store_id,id,'2099-03-01T09:00:00Z' FROM service_requests LIMIT 1`));
  } finally { await db.close(); }
});
