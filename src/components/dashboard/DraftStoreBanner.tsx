import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ExternalLink, Eye } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';
import { useSubscriptionModal } from '@/contexts/SubscriptionModalContext';
import { OfferCountdown } from '@/components/offers/OfferCountdown';
import { getSubscriberAccess } from '@/lib/subscriptionAccess';
import { formatCurrencyI18n, type SupportedCurrency, type SupportedLanguage } from '@/lib/i18n';
import { PUBLISH_QUERY_PARAM } from '@/components/corretor/StorefrontAvailabilityScreens';

export function useIsDraftStore(): boolean {
  const { user } = useAuth();
  return user?.role === 'corretor' && getSubscriberAccess(user.plan_status).isDraft;
}

/**
 * Fixed strip on top of the dashboard while the store is an unpublished draft:
 * says only the owner can see the vitrine and offers the one action that changes
 * that (subscribing = publishing), with the welcome discount when there is one.
 * Also honors `?publicar=1` (the storefront's draft bar links here) by opening
 * the plan modal.
 */
export function DraftStoreBanner() {
  const { user } = useAuth();
  const isDraftStore = useIsDraftStore();
  const { openModal, signupOffer, clearSignupOffer } = useSubscriptionModal();
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    if (!isDraftStore || searchParams.get(PUBLISH_QUERY_PARAM) !== '1') return;
    openModal(false);
    const next = new URLSearchParams(searchParams);
    next.delete(PUBLISH_QUERY_PARAM);
    setSearchParams(next, { replace: true });
  }, [isDraftStore, searchParams, setSearchParams, openModal]);

  if (!isDraftStore || !user) return null;

  const offerLabel = signupOffer
    ? signupOffer.discount_type === 'percent'
      ? `${signupOffer.discount_value}% OFF`
      : `${formatCurrencyI18n(signupOffer.discount_value, (user.currency || 'BRL') as SupportedCurrency, (user.language || 'pt-BR') as SupportedLanguage)} OFF`
    : null;

  return (
    <div className="w-full bg-neutral-900 text-white">
      <div className="flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-start gap-2 text-sm">
          <Eye className="mt-0.5 h-4 w-4 shrink-0 text-white/70" />
          <p className="min-w-0">
            <strong className="font-semibold">Sua vitrine está em rascunho.</strong>{' '}
            <span className="text-white/75">Só você consegue ver. Publique para seus clientes verem e mandarem pedidos.</span>
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {user.slug && (
            <Button asChild size="sm" variant="ghost" className="h-8 text-white hover:bg-white/10 hover:text-white">
              <a href={`/${user.slug}`} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                Ver vitrine
              </a>
            </Button>
          )}
          {signupOffer?.deadline && (
            <span className="hidden md:inline-flex">
              <OfferCountdown dataFim={signupOffer.deadline} corDestaque="#ffffff" compact hideDays onExpired={clearSignupOffer} />
            </span>
          )}
          <Button size="sm" variant="secondary" className="h-8 rounded-full" onClick={() => openModal(false)}>
            Publicar vitrine{offerLabel ? ` · ${offerLabel}` : ''}
          </Button>
        </div>
      </div>
    </div>
  );
}
