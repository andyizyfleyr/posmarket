import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { build } from 'esbuild';
import { createRequire, Module } from 'node:module';

const root = process.cwd();
const mocks = {
  '@/db': `exports.db={execute: async (query)=>globalThis.__serviceTest.execute(query)};`,
  '@/lib/authorization': `exports.getAuthUserId=async()=>globalThis.__serviceTest.user; exports.requireStoreAccess=async()=>({ok:globalThis.__serviceTest.access});`,
  '@/lib/current-store': `exports.resolveStorePermissions=async()=>({permissions:globalThis.__serviceTest.permissions});`,
  '@/utils/permissions': `exports.FULL_PERMISSIONS={canManageProducts:true,canManageOrders:true};`,
  '@/lib/rate-limit-db': `exports.rateLimitShared=async()=>({ok:globalThis.__serviceTest.rate});`,
};
async function load() {
  const result = await build({ entryPoints: [path.join(root,'src/app/actions/services.ts')], bundle: true, platform:'node', format:'cjs', packages:'external', write:false, plugins:[{name:'mock',setup(b){
    b.onResolve({filter:/.*/}, args => {
      if (mocks[args.path]) return {path:args.path, namespace:'mock'};
      if (args.path.startsWith('@/')) return b.resolve(path.join(root,'src',args.path.slice(2)), {resolveDir:root,kind:args.kind});
    });
    b.onLoad({filter:/.*/,namespace:'mock'}, args=>({contents:mocks[args.path],loader:'js'}));
  }}] });
  const file = path.join(root,'tests/services/__bundle.cjs');
  const mod = new Module(file); mod.filename=file; mod.paths=createRequire(import.meta.url).resolve.paths('drizzle-orm'); mod._compile(result.outputFiles[0].text,file); return mod.exports;
}
const ID='11111111-1111-4111-8111-111111111111';
const USER='22222222-2222-4222-8222-222222222222';
test('actions services : aucun accès privé sans session ou permission', async () => {
  let calls=0;
  globalThis.__serviceTest={user:null,access:false,permissions:{},rate:true,execute:async()=>{calls++;return {rows:[]}}};
  const actions=await load();
  assert.equal((await actions.listMyServiceRequestsAction()).success,false);
  assert.equal((await actions.listStoreServiceRequestsAction(ID)).success,false);
  assert.equal((await actions.listServiceAgendaAction(ID)).success,false);
  assert.equal((await actions.getServiceRequestHistoryAction(ID)).success,false);
  assert.equal((await actions.reportServiceDisputeAction(ID,'confirmed','Un problème sérieux')).success,false);
  assert.equal((await actions.setServiceOfferingActiveAction(ID,ID,true)).success,false);
  assert.equal((await actions.createServiceRequestAction({serviceId:ID,termsVersion:'a'.repeat(32),requestedAt:null,note:''})).success,false);
  assert.equal(calls,0);
});
test('actions services : les données supplémentaires et les prix fournis par le client sont rejetés', async () => {
  let calls=0;
  globalThis.__serviceTest={user:USER,access:true,permissions:{canManageOrders:true},rate:true,execute:async()=>{calls++;return {rows:[]}}};
  const actions=await load();
  assert.equal((await actions.createServiceRequestAction({serviceId:ID,termsVersion:'a'.repeat(32),requestedAt:null,note:'',priceXof:1})).success,false);
  assert.equal(calls,0);
});
test('actions services : refus des transitions non autorisées et des courses concurrentes', async () => {
  let calls=0;
  globalThis.__serviceTest={user:USER,access:false,permissions:{},rate:true,execute:async()=>{calls++;return {rows: calls===1 ? [{store_id:ID,customer_id:USER}] : []}}};
  const actions=await load();
  assert.equal((await actions.transitionServiceRequestAction(ID,'pending','confirmed')).success,false);
  assert.equal(calls,1);
  calls=0;
  const result=await actions.transitionServiceRequestAction(ID,'pending','cancelled_by_client');
  assert.equal(result.success,false);
  assert.match(result.error,/changé/);
  // La demande a changé : un contrôle supplémentaire vérifie qu'aucun
  // encaissement n'explique l'échec avant de renvoyer le message générique.
  assert.equal(calls,3);
});

test('actions services : une prestation payée ne peut pas être annulée', async () => {
  let calls=0;
  globalThis.__serviceTest={user:USER,access:true,permissions:{canManageOrders:true},rate:true,execute:async()=>{
    calls++;
    if (calls===1) return {rows:[{store_id:ID,customer_id:USER}]};
    if (calls===2) return {rows:[]};
    return {rows:[{exists:1}]};
  }};
  const actions=await load();
  const result=await actions.transitionServiceRequestAction(ID,'confirmed','cancelled_by_client');
  assert.equal(result.success,false);
  assert.match(result.error,/litige/i);
  assert.equal(calls,3);
});
