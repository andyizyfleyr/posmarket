import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { storeProfileFields } from '../../src/lib/store-profile';

test('les valeurs enregistrées dans les réglages remplacent les anciennes colonnes', () => {
  assert.deepEqual(storeProfileFields({ description: 'Nouveau texte', country: 'Togo' }, { description: 'top', address: 'Bénin' }), { description: 'Nouveau texte', country: 'Togo' });
});
test('une valeur volontairement effacée ne réapparaît pas', () => {
  assert.deepEqual(storeProfileFields({ description: '', country: '' }, { description: 'top', address: 'Bénin' }), { description: '', country: '' });
});
test('les anciens comptes conservent leurs données en absence de réglages', () => {
  assert.deepEqual(storeProfileFields({}, { description: 'top', address: 'Bénin' }), { description: 'top', country: 'Bénin' });
});
