import Link from 'next/link';
import { listMyServiceRequestsAction } from '@/app/actions/services';
import MyServiceRequests, { type ClientRequest } from '@/components/services/MyServiceRequests';

export const dynamic = 'force-dynamic';
export default async function MyServicesPage() {
  const data = await listMyServiceRequestsAction();
  return <main className="min-h-screen bg-stone-50 px-3 py-6"><div className="mx-auto max-w-3xl"><Link href="/mon-compte" className="text-sm font-semibold text-orange-700">← Mon compte</Link><h1 className="mt-3 text-xl font-bold">Mes demandes de services</h1>{data.success ? <MyServiceRequests paymentsEnabled={process.env.SERVICE_PAYMENTS_ENABLED === 'true'} requests={(data.requests || []) as unknown as ClientRequest[]} /> : <p role="alert" className="mt-4 text-sm text-red-700">{data.error} <Link href="/login" className="underline">Se connecter</Link></p>}</div></main>;
}
