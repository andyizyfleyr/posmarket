import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { build } from 'esbuild';
import { createRequire, Module } from 'node:module';
const root=process.cwd();
const mocks={
  '@/db':`exports.db={execute:async()=>globalThis.__paymentTest.execute()};`,
  '@/lib/authorization':`exports.getAuthUserId=async()=>globalThis.__paymentTest.user;`,
  '@/lib/rate-limit-db':`exports.rateLimitShared=async()=>({ok:true});`,
  '@/lib/store-payments':`exports.loadStorePaymentCredential=async()=>({secretKey:'sk_test_1'});exports.pickPublicConfig=x=>x;exports.looksLikeLiveKey=()=>false;exports.looksLikeSandboxKey=()=>false;`,
  '@/lib/services/fedapay':`exports.credentialFingerprint=()=> 'a'.repeat(64); exports.createServiceTransaction=async()=>{globalThis.__paymentTest.created++;return '123'}; exports.verifyServiceTransaction=async()=>globalThis.__paymentTest.providerStatus; exports.serviceCheckoutUrl=async()=> 'https://checkout.fedapay.com/x';`,
};
async function load() {
  const result=await build({entryPoints:[path.join(root,'src/app/actions/service-payments.ts')],bundle:true,platform:'node',format:'cjs',packages:'external',write:false,plugins:[{name:'mock',setup(b){b.onResolve({filter:/.*/},args=>{if(mocks[args.path])return {path:args.path,namespace:'mock'}; if(args.path.startsWith('@/'))return b.resolve(path.join(root,'src',args.path.slice(2)),{resolveDir:root,kind:args.kind});});b.onLoad({filter:/.*/,namespace:'mock'},args=>({contents:mocks[args.path],loader:'js'}));}}]});
  const file=path.join(root,'tests/services/__payment_bundle.cjs');const mod=new Module(file);mod.filename=file;mod.paths=createRequire(import.meta.url).resolve.paths('drizzle-orm');mod._compile(result.outputFiles[0].text,file);return mod.exports;
}
const id='11111111-1111-4111-8111-111111111111';
test('paiement service : refus sans session, sans activation et pour une demande étrangère',async()=>{
  const oldFlag=process.env.SERVICE_PAYMENTS_ENABLED; process.env.SERVICE_PAYMENTS_ENABLED='true';
  try {
    let calls=0;globalThis.__paymentTest={user:null,created:0,execute:async()=>{calls++;return {rows:[]}}}; const actions=await load();
    assert.equal((await actions.startServicePaymentAction(id)).success,false); assert.equal((await actions.refreshServicePaymentAction(id)).success,false); assert.equal(calls,0);
    globalThis.__paymentTest.user=id;
    process.env.SERVICE_PAYMENTS_ENABLED='false';assert.equal((await actions.startServicePaymentAction(id)).success,false);assert.equal(calls,0);
    process.env.SERVICE_PAYMENTS_ENABLED='true';assert.equal((await actions.startServicePaymentAction(id)).success,false); assert.equal(globalThis.__paymentTest.created,0);
    assert.equal((await actions.refreshServicePaymentAction(id)).success,false); assert.equal(globalThis.__paymentTest.created,0);
  } finally { if(oldFlag===undefined) delete process.env.SERVICE_PAYMENTS_ENABLED; else process.env.SERVICE_PAYMENTS_ENABLED=oldFlag; }
});
test('paiement service : aucun démarrage pour un devis ou une demande non confirmée',async()=>{
  const oldFlag=process.env.SERVICE_PAYMENTS_ENABLED;process.env.SERVICE_PAYMENTS_ENABLED='true';
  try {
    let row={store_id:id,status:'confirmed',email:'a@example.com',snapshot:{priceType:'quote',priceXof:5000}};
    globalThis.__paymentTest={user:id,created:0,execute:async()=>({rows:[row]})}; const actions=await load();
    assert.equal((await actions.startServicePaymentAction(id)).success,false);
    row={...row,status:'pending',snapshot:{priceType:'fixed',priceXof:5000}};
    assert.equal((await actions.startServicePaymentAction(id)).success,false);assert.equal(globalThis.__paymentTest.created,0);
  } finally { if(oldFlag===undefined) delete process.env.SERVICE_PAYMENTS_ENABLED;else process.env.SERVICE_PAYMENTS_ENABLED=oldFlag; }
});
test('paiement service : le montant et la transaction proviennent du serveur',async()=>{
  const oldFlag=process.env.SERVICE_PAYMENTS_ENABLED,oldUrl=process.env.NEXT_PUBLIC_SITE_URL;
  process.env.SERVICE_PAYMENTS_ENABLED='true';process.env.NEXT_PUBLIC_SITE_URL='https://example.com';
  try {
    const payment={store_id:id,amount_xof:5000,environment:'sandbox',credential_fingerprint:'a'.repeat(64),provider_transaction_id:'123',status:'pending'};
    const responses=[{rows:[{store_id:id,status:'confirmed',email:'a@example.com',snapshot:{priceType:'fixed',priceXof:5000}}]}, {rows:[{config:{env:'sandbox',publicKey:'pk_test_1'},enabled:true}]}, {rows:[{request_id:id}]}, {rows:[{request_id:id}]}, {rows:[payment]}];
    globalThis.__paymentTest={user:id,created:0,providerStatus:'pending',execute:async()=>{const value=responses.shift();if(!value) throw new Error('unexpected query');return value;}};
    const actions=await load(); const result=await actions.startServicePaymentAction(id);
    assert.equal(result.success,true);assert.equal(globalThis.__paymentTest.created,1);assert.equal(result.url,'https://checkout.fedapay.com/x');
    const refreshResponses=[{rows:[payment]},{rows:[{config:{env:'sandbox',publicKey:'pk_test_1'},enabled:true}]},{rows:[]}];
    globalThis.__paymentTest.providerStatus='paid';globalThis.__paymentTest.execute=async()=>{const value=refreshResponses.shift();if(!value)throw new Error('unexpected query');return value;};
    assert.deepEqual(await actions.refreshServicePaymentAction(id),{success:true,status:'paid'});
  } finally { if(oldFlag===undefined)delete process.env.SERVICE_PAYMENTS_ENABLED;else process.env.SERVICE_PAYMENTS_ENABLED=oldFlag;if(oldUrl===undefined)delete process.env.NEXT_PUBLIC_SITE_URL;else process.env.NEXT_PUBLIC_SITE_URL=oldUrl; }
});
