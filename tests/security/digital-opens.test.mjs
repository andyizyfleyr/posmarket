import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { readDigitalOpenStats } from '../../src/lib/digital-opens.ts';
import { displayedOpens } from '../../src/lib/digital-cta.ts';

/**
 * Ouvertures d'un achat numérique.
 *
 * Le tableau de bord affichait « Ouvertures » à partir de `download_count`,
 * qui n'augmente qu'à la fin d'un transfert de fichier. Un acheteur d'accès,
 * de licence ou de rendez-vous n'a aucun octet à transférer : sa visite ne
 * comptait jamais, la carte restait à zéro et le taux de récupération figé.
 *
 * Ce fichier verrouille la séparation des deux mesures : les retraits servent
 * au quota, les ouvertures servent aux statistiques.
 */

const read = (file) => readFileSync(path.join(process.cwd(), file), 'utf8');

const page = read('src/app/telechargement/[token]/page.tsx');
const dashboard = read('src/views/DashboardView.tsx');
const ordersView = read('src/views/OrdersView.tsx');
const access = read('src/lib/digital-access.ts');
const opens = read('src/lib/digital-opens.ts');
const route = read('src/app/api/digital/[token]/route.ts');

test('les ouvertures se lisent même sur un contexte vide ou abîmé', () => {
  assert.deepEqual(readDigitalOpenStats(null), { opens: 0, lastOpenAt: null });
  assert.deepEqual(readDigitalOpenStats(undefined), { opens: 0, lastOpenAt: null });
  assert.deepEqual(readDigitalOpenStats('n’importe quoi'), { opens: 0, lastOpenAt: null });
  assert.equal(readDigitalOpenStats({ opens: 3 }).opens, 3);
  // Un compteur négatif ou illisible ne doit jamais s'afficher.
  assert.equal(readDigitalOpenStats({ opens: -2 }).opens, 0);
  assert.equal(readDigitalOpenStats({ opens: 'beaucoup' }).opens, 0);
  const withDate = readDigitalOpenStats({ opens: 1, lastOpenAt: '2026-12-30T09:34:00.000Z' });
  assert.equal(withDate.lastOpenAt.toISOString(), '2026-12-30T09:34:00.000Z');
  // Les choix de la vente (durée, créneau) ne sont pas confondus avec des ouvertures.
  assert.equal(readDigitalOpenStats({ variant: '30 j', opens: 2 }).opens, 2);
});

test('le compteur d’ouvertures s’incrémente sans écraser le reste du contexte', () => {
  assert.match(opens, /jsonb_set\(/, 'l’incrément n’est pas atomique');
  assert.match(opens, /->> 'opens'/, 'la valeur précédente n’est pas relue');
  // Un cast direct lèverait 22P02 sur une valeur abîmée : on filtre d'abord.
  assert.match(opens, /\^\[0-9\]\+\$/, 'le cast n’est pas protégé contre une valeur illisible');
  assert.match(opens, /\|\| jsonb_build_object\('lastOpenAt'/, 'la date d’ouverture n’est pas posée');
  /*
   * Aucune migration : la base de production n'est migrée que sur demande
   * (`ENABLE_MIGRATIONS`). Un SELECT sur une colonne absente casserait la page
   * de l'acheteur au déploiement suivant.
   */
  const migrations = readdirSync(path.join(process.cwd(), 'drizzle')).filter((name) => name.endsWith('.sql'));
  assert.equal(
    migrations.some((name) => /open_count|opened_at/.test(read(`drizzle/${name}`))),
    false,
    'une migration porte le compteur d’ouvertures : le déploiement dépendrait d’une migration',
  );
});

test('ouvrir son achat se compte, après la vérification du droit', () => {
  assert.match(access, /export async function recordDigitalOpen/, 'aucun compteur d’ouverture');
  assert.match(access, /await bumpDigitalOpen\(info\.entitlementId\)/, 'le compteur n’est pas incrémenté');
  // La page attend l'écriture : lancée en tâche de fond, elle était coupée.
  assert.match(
    page,
    /await recordDigitalOpen\(\{ entitlementId: info\.entitlementId, storeId: info\.storeId \}\)/,
    'la page ne compte pas l’ouverture, ou ne l’attend pas',
  );
  const ready = page.indexOf("if (info.reason !== 'ready')");
  const record = page.indexOf('await recordDigitalOpen(');
  assert.ok(ready > 0 && record > ready, 'le comptage passe avant la vérification du droit');
  assert.match(page, /next-router-prefetch/, 'le préchargement de Next compterait deux fois');
  assert.match(page, /previewBot/, 'les aperçus de lien des messageries sont comptés');
});

test('le tableau de bord lit les ouvertures, pas seulement les retraits', () => {
  assert.match(dashboard, /const sumOpens =/, 'la carte « Ouvertures » ne somme pas les ouvertures');
  assert.match(
    dashboard,
    /Number\(entry\.openCount\) > 0 \|\| Number\(entry\.downloadCount\) > 0/,
    'un retrait n’est plus reconnu comme une récupération (achats antérieurs)',
  );
  assert.equal(
    /sumDownloads/.test(dashboard),
    false,
    'la carte « Ouvertures » compte encore les seuls retraits',
  );
  // Les données de la carte arrivent par la liste des droits, jamais d'un compteur figé.
  assert.match(read('src/db/api.ts'), /openCount: readDigitalOpenStats\(row\.context\)\.opens/);
});

test('la fiche de commande du vendeur affiche le compteur d’ouvertures', () => {
  assert.match(ordersView, /Ouvertures : <span[^>]*>\{displayedOpens\(entry\)\}/);
  assert.match(ordersView, /lastOpenAt/, 'la date du dernier accès ignore l’ouverture');
});

test('un fichier reste « récupéré » au retrait, un accès à l’ouverture', () => {
  // Le badge de la commande ne peut pas dire « téléchargé » sur une simple visite.
  assert.match(ordersView, /const recovered = isFileKind\(kind\)/, 'le badge mélange les deux mesures');
  const csv = read('src/app/actions/export.ts');
  assert.match(csv, /kind === 'file' \|\| kind === 'preorder'/, 'le CSV ne distingue plus les natures');
  // La relance « lien reçu, jamais ouvert » ne doit plus viser un acheteur venu.
  assert.match(
    read('src/lib/digital-delivery.ts'),
    /COALESCE\(\$\{digitalEntitlements\.context\} ->> 'opens', '0'\)/,
    'la relance se fie encore au seul compteur de retraits',
  );
});

test('la carte ne peut pas annoncer moins d’ouvertures que d’acheteurs récupérés', () => {
  // Le compteur est né le 30/12 : les visites d'avant n'existent pas en base,
  // mais un retrait prouve au moins une ouverture.
  assert.equal(displayedOpens({ openCount: 0, downloadCount: 2 }), 1);
  assert.equal(displayedOpens({ openCount: 5, downloadCount: 2 }), 5);
  assert.equal(displayedOpens({ openCount: 0, downloadCount: 0 }), 0);
  assert.equal(displayedOpens({}), 0);
  assert.equal(displayedOpens(null), 0);
  for (const entry of [
    { openCount: 0, downloadCount: 1 },
    { openCount: 0, downloadCount: 9 },
    { openCount: 2, downloadCount: 0 },
  ]) {
    assert.ok(displayedOpens(entry) > 0, 'un acheteur récupéré afficherait zéro ouverture');
  }
  // Les deux cartes du tableau de bord lisent la même règle.
  assert.match(dashboard, /displayedOpens\(entry\)/);
  assert.match(read('src/app/actions/export.ts'), /displayedOpens\(\{/);
});

test('un retrait rafraîchit le cache des commandes du vendeur', () => {
  assert.match(route, /refreshTag\(`orders:\$\{info\.storeId\}`\)/);
  assert.match(access, /refreshTag\(`orders:\$\{info\.storeId\}`\)/);
  assert.equal(
    existsSync(path.join(process.cwd(), 'drizzle/0083_digital_open_count.sql')),
    false,
    'la migration abandonnée est de retour',
  );
});
