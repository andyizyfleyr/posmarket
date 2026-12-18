import test from 'node:test';
import assert from 'node:assert/strict';
import { canTransitionServiceRequest, createServiceSnapshot, serviceOfferingSchema, serviceRequestSchema, validateRequestedDate } from '../../src/lib/services/domain';

const offering = { name: ' Coiffure ', description: 'Coupe', included: 'Shampooing', excluded: '', durationMinutes: 60, bookingMode: 'request', venue: 'provider', priceType: 'fixed', priceXof: 5000, cancellationPolicy: 'Prévenir avant le rendez-vous', active: true } as const;

test('les conditions de la demande sont validées et figées', () => {
  const snapshot = createServiceSnapshot(offering);
  assert.equal(snapshot.name, 'Coiffure');
  assert.equal(snapshot.priceXof, 5000);
  assert.ok(Object.isFrozen(snapshot));
  assert.throws(() => createServiceSnapshot({ ...offering, active: false }));
});

test('prix, durée et types incohérents ou manipulés sont refusés', () => {
  for (const patch of [{ priceXof: -1 }, { priceXof: 0.1 }, { priceXof: null }, { durationMinutes: 0 }, { priceType: 'quote' }, { extra: 'inattendu' }]) {
    assert.equal(serviceOfferingSchema.safeParse({ ...offering, ...patch }).success, false);
  }
  assert.equal(serviceOfferingSchema.safeParse({ ...offering, bookingMode: 'quote', priceType: 'quote', priceXof: null }).success, true);
});

test('seul le prestataire confirme ou refuse et le client annule sa demande', () => {
  assert.equal(canTransitionServiceRequest('pending', 'confirmed', 'provider'), true);
  assert.equal(canTransitionServiceRequest('pending', 'confirmed', 'client'), false);
  assert.equal(canTransitionServiceRequest('pending', 'cancelled_by_client', 'client'), true);
  assert.equal(canTransitionServiceRequest('declined', 'completed', 'provider'), false);
  assert.equal(canTransitionServiceRequest('completed', 'disputed', 'client'), true);
  assert.equal(canTransitionServiceRequest('disputed', 'confirmed', 'provider'), false);
});

test('les dates doivent avoir un fuseau et être futures', () => {
  const now = new Date('2026-01-01T00:00:00Z');
  assert.equal(validateRequestedDate('2026-01-01T02:00:00+01:00', now), true);
  assert.equal(validateRequestedDate('2025-12-31T23:00:00Z', now), false);
  assert.equal(validateRequestedDate('2026-01-01T02:00:00', now), false);
  assert.equal(validateRequestedDate(null, now), true);
  assert.equal(serviceRequestSchema.safeParse({ serviceId: 'bad', termsVersion: 'a'.repeat(32), requestedAt: null, note: '' }).success, false);
});
