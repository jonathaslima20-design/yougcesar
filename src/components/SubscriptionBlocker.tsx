import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useSubscriptionModal } from '@/contexts/SubscriptionModalContext';
import { useSignupOffer } from '@/hooks/useSignupOffer';
import SubscriptionModal from '@/components/subscription/SubscriptionModal';
import { getSubscriberAccess } from '@/lib/subscriptionAccess';

export default function SubscriptionBlocker() {
  const { user, loading } = useAuth();
  const location = useLocation();
  const { isOpen, isForced, limitReason, offerDiscount, signupOffer, setForced, openModal, closeModal, forceClose } = useSubscriptionModal();

  const isOnCheckout = location.pathname === '/dashboard/checkout';

  const { isSubscriber: hasActivePlan, isFreePlan, isExpired, isSuspended, isTrial, isTrialExpired, isDraft } = getSubscriberAccess(user?.plan_status);
  const isAdminOrPartner = user?.role === 'admin' || user?.role === 'parceiro';
  // Unlocked dashboard: paying subscriber or an active trial (both give full access).
  const unlocked = hasActivePlan || isTrial;
  // Never paid: the store is a draft ("monte antes, pague para publicar"). The
  // dashboard stays usable to build it, with no forced plan modal; the
  // "boas-vindas" offer is loaded for the draft banner and the plan modal.
  const isDraftStore = !isAdminOrPartner && isDraft;

  useSignupOffer(!loading && !!user && isDraftStore);

  useEffect(() => {
    if (loading || !user) return;

    if (isAdminOrPartner) {
      forceClose();
      return;
    }

    if (isFreePlan) return;

    // Draft store: never forced. If the forced modal was left open from an
    // earlier state, drop the forced flag so it can be closed normally.
    if (isDraftStore) {
      if (isForced) setForced(false);
      return;
    }

    if (unlocked) {
      if (isForced) forceClose();
      return;
    }

    // User is blocked (expired/suspended/trial ended) but on checkout — hide modal, keep forced state
    if ((isSuspended || isExpired || isTrialExpired || !unlocked) && isOnCheckout) {
      if (isOpen) closeModal();
      if (!isForced) setForced(true);
      return;
    }

    // User is blocked and NOT on checkout — force modal open
    if ((isSuspended || isExpired || isTrialExpired || !unlocked) && !isOpen) {
      openModal(true);
      setForced(true);
    }
  }, [user, loading, isOnCheckout]);

  // Don't render the modal overlay when on checkout page
  if (isOnCheckout) return null;

  return (
    <SubscriptionModal
      open={isOpen}
      onOpenChange={(open) => { if (!open) closeModal(); }}
      isForced={isForced}
      limitReason={limitReason}
      planStatus={user?.plan_status}
      offerDiscount={offerDiscount}
      signupOffer={signupOffer}
    />
  );
}
