import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useSubscriptionModal } from '@/contexts/SubscriptionModalContext';
import { fetchOfferForCheckout } from '@/lib/offerService';

// Botão "Ver os planos" / "Usar meu desconto" dos e-mails das automações:
// /dashboard?assinar=1[&oferta=<id>]. Abre a escolha de plano e, se a oferta
// ainda vale para este lojista (o e-mail a atribuiu com prazo), já com o
// desconto aplicado. Os parâmetros saem da URL depois de lidos.
export function useEmailOfferLink() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { openModal, openModalWithOffer } = useSubscriptionModal();
  const handledRef = useRef<string | null>(null);

  useEffect(() => {
    if (!user?.id) return;
    const params = new URLSearchParams(location.search);
    if (params.get('assinar') !== '1') return;
    if (handledRef.current === location.search) return;
    handledRef.current = location.search;

    const offerId = params.get('oferta');
    params.delete('assinar');
    params.delete('oferta');
    const rest = params.toString();
    navigate(`${location.pathname}${rest ? `?${rest}` : ''}`, { replace: true });

    if (user.plan_status === 'active') return;

    if (!offerId || user.referred_by) {
      openModal(false);
      return;
    }

    fetchOfferForCheckout(offerId, user.id)
      .then((info) => {
        if (!info || !info.discount_type || info.discount_value <= 0) {
          toast.info('Esta oferta não está mais disponível, mas você ainda pode escolher um plano.');
          openModal(false);
          return;
        }
        openModalWithOffer({
          offer_id: info.offer.id,
          discount_type: info.discount_type,
          discount_value: info.discount_value,
          offer_title: info.offer.titulo || 'Oferta especial',
        });
      })
      .catch(() => openModal(false));
  }, [location.search, location.pathname, user, navigate, openModal, openModalWithOffer]);
}
