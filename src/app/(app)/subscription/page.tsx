import { redirect } from 'next/navigation';
import SubscriptionClientWrapper from './SubscriptionClientWrapper';
import { getAuthUserId } from '@/lib/authorization';
import { getProfileById } from '@/lib/profile-by-id';
import { updateSubscriptionAction, createSubscriptionPaymentAction, confirmKkiapayPaymentAction, confirmFedapayPaymentAction, confirmFeexpayPaymentAction } from '@/app/actions/subscription';
import { syncKkiapaySubscriptions } from '@/lib/subscriptionSync';
import { reconcileSaspaySubscription, syncSaspaySubscriptions, type SaspayReconciliation } from '@/lib/saspaySubscriptions';
import { loadPaymentConfig } from '@/lib/paymentConfig';
import { UserSubscription, SubscriptionTier, SubscriptionDuration } from '@/types';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

type SubscriptionSearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

export default async function SubscriptionPage({ searchParams }: { searchParams: SubscriptionSearchParams }) {
  const sp = await searchParams;
  const returnedFromSaspay = sp.saspay === 'return';
  const config = await loadPaymentConfig();
  // Ne jamais afficher le message legacy de succès sur un retour SasPay forgé.
  const returnedFromPayment = config.provider !== 'saspay' && !returnedFromSaspay && (sp.returned === '1' || sp.kkiapay === 'return' || sp.fedapay === 'return');

  // Session applicative : depuis la bascule vers les identifiants, Supabase
  // ne porte plus l'identité — cette page renvoyait alors une page blanche.
  const userId = await getAuthUserId();
  if (!userId) redirect('/login');

  if (returnedFromPayment) {
    try {
      await syncKkiapaySubscriptions(userId);
    } catch (error) {
      console.error('Subscription reconciliation error:', error);
    }
  }

  let saspayPaymentResult: SaspayReconciliation | 'error' | undefined;
  if (returnedFromSaspay) {
    try {
      saspayPaymentResult = await reconcileSaspaySubscription({
        transactionId: typeof sp.payment === 'string' ? sp.payment : '',
        userId,
        apiKey: config.saspayApiKey,
      });
    } catch {
      // La redirection ne prouve pas le paiement : ne jamais afficher un succès ici.
      saspayPaymentResult = 'error';
    }
  } else {
    await syncSaspaySubscriptions(config.saspayApiKey, userId).catch(() => undefined);
  }

  const profile = await getProfileById(userId);

  const userSubscription: UserSubscription = {
    tier: (profile?.subscriptionTier as SubscriptionTier) || 'NONE',
    duration: (profile?.subscriptionDuration as SubscriptionDuration) || 'monthly',
    startDate: String(profile?.subscriptionStartDate || new Date().toISOString()),
    endDate: String(profile?.subscriptionEndDate || new Date().toISOString()),
    status: (profile?.subscriptionStatus as UserSubscription['status']) || 'NONE'
  };

  return (
    <SubscriptionClientWrapper
      currentSubscription={userSubscription}
      userRole={profile?.isSuperAdmin ? 'SUPER_ADMIN' : 'OWNER'}
      onUpdateSubscription={updateSubscriptionAction}
      onCreatePayment={createSubscriptionPaymentAction}
      onConfirmPayment={
        config.provider === 'feexpay'
          ? confirmFeexpayPaymentAction
          : config.provider === 'fedapay'
            ? confirmFedapayPaymentAction
            : confirmKkiapayPaymentAction
      }
      kkiapayPublicKey={config.kkiapayPublicKey || ''}
      kkiapayEnv={config.kkiapayEnv || 'sandbox'}
      fedapayPublicKey={config.fedapayPublicKey || ''}
      fedapayEnv={config.fedapayEnv || 'sandbox'}
      feexpayShopId={config.feexpayShopId || ''}
      feexpayApiKey={config.feexpayApiKey || ''}
      feexpayEnv={config.feexpayEnv || 'sandbox'}
      paymentProvider={config.provider}
      userName={profile?.fullName ? String(profile.fullName) : ''}
      userEmail={String(profile?.email ?? '')}
      userAvatarUrl={profile?.avatarUrl ?? null}
      userPhone={profile?.phone ? String(profile.phone) : ''}
      paymentReturned={returnedFromPayment}
      saspayPaymentResult={saspayPaymentResult}
    />
  );
}
