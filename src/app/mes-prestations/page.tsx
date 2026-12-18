import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { listMyServiceRequestsAction } from '@/app/actions/services';
import MyServiceRequests, { type ClientRequest } from '@/components/services/MyServiceRequests';

export const dynamic = 'force-dynamic';

export default async function MyServicesPage() {
  const data = await listMyServiceRequestsAction();
  return (
    <main className="min-h-screen bg-stone-50 px-3 py-5 sm:px-6 sm:py-8">
      <div className="mx-auto w-full max-w-3xl">
        <Link
          href="/mon-compte"
          className="inline-flex items-center gap-1 text-xs font-bold text-stone-500 hover:text-orange-700"
        >
          <ArrowLeft size={14} /> Mon compte
        </Link>
        <h1 className="mt-2 text-lg font-bold uppercase tracking-tight text-stone-900 sm:text-xl">
          Mes demandes de services
        </h1>
        <p className="mt-0.5 text-xs font-semibold text-stone-500">
          Suivi des demandes, rendez-vous et paiements
        </p>
        {data.success ? (
          <MyServiceRequests
            paymentsEnabled={process.env.SERVICE_PAYMENTS_ENABLED === 'true'}
            requests={(data.requests || []) as unknown as ClientRequest[]}
          />
        ) : (
          <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {data.error}{' '}
            <Link href="/login" className="font-semibold underline">
              Se connecter
            </Link>
          </p>
        )}
      </div>
    </main>
  );
}
