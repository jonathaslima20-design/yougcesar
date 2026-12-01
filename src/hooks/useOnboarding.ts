import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import { getSubscriberAccess } from '@/lib/subscriptionAccess';
import { SETUP_WIZARD_STEP } from '@/lib/storeSetup';
import { usePlatformPaymentsEnabled } from '@/hooks/usePlatformPaymentsEnabled';

/**
 * "Primeiros passos": a guide in two phases.
 *
 * - Before publishing (draft store): build the vitrine, first product, 5 products,
 *   categories, publish.
 * - After publishing: link on the Instagram bio, share on WhatsApp, delivery,
 *   online payment (when the platform has it on), first order.
 *
 * Each task completes from real data (products, categories, orders, settings)
 * except the two that can't be observed (Instagram bio, WhatsApp share), which
 * the merchant confirms. Every task knows which screen does it and which element
 * to point at (the `dica` coach mark, see components/dashboard/GuideTip.tsx).
 */
export type OnboardingStepId =
  | 'setup_wizard'
  | 'first_product'
  | 'five_products'
  | 'categories'
  | 'publish'
  | 'instagram_bio'
  | 'share'
  | 'delivery'
  | 'online_payment'
  | 'first_order';

export interface OnboardingStep {
  id: OnboardingStepId;
  title: string;
  description: string;
  completed: boolean;
  actionLabel: string;
  /** Where the action happens; `dica` param points the coach mark at the element. */
  href?: string;
  /** Can't be checked from data: the merchant confirms it. */
  manual?: boolean;
  /** Progress inside the task, e.g. 3 of 5 products. */
  progress?: { current: number; target: number };
}

interface OnboardingState {
  steps: OnboardingStep[];
  phase: 'build' | 'grow';
  completedCount: number;
  totalSteps: number;
  progressPercent: number;
  isVisible: boolean;
  isDismissed: boolean;
  allPracticalStepsDone: boolean;
  loading: boolean;
  completeStep: (stepId: OnboardingStepId) => Promise<void>;
  toggleDismissed: () => Promise<void>;
  refresh: () => void;
}

interface Counts {
  products: number;
  categories: number;
  orders: number;
  hasDelivery: boolean;
  onlinePayment: boolean;
}

const FIVE = 5;

/** How long after signup the published-store guide stays on screen. */
const GUIDE_WINDOW_DAYS = 30;

function isPastGuideWindow(createdAt?: string | null): boolean {
  if (!createdAt) return false;
  const created = new Date(createdAt).getTime();
  if (Number.isNaN(created)) return false;
  return Date.now() - created > GUIDE_WINDOW_DAYS * 24 * 60 * 60 * 1000;
}

export function useOnboarding(): OnboardingState {
  const { user, refreshUser } = useAuth();
  const access = getSubscriberAccess(user?.plan_status);
  const isDraft = user?.role === 'corretor' && access.isDraft;
  const { enabled: platformPaymentsEnabled } = usePlatformPaymentsEnabled(user?.id);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (!user?.id) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      const [products, categories, orders, settings] = await Promise.all([
        supabase.from('products').select('id', { count: 'exact', head: true }).eq('user_id', user.id),
        supabase.from('user_product_categories').select('id', { count: 'exact', head: true }).eq('user_id', user.id),
        supabase.from('orders').select('id', { count: 'exact', head: true }).eq('store_owner_id', user.id),
        supabase.from('user_storefront_settings').select('settings').eq('user_id', user.id).maybeSingle(),
      ]);
      if (cancelled) return;
      const checkout = (settings.data?.settings as { checkout?: { deliveryOptions?: { enabled?: boolean }[]; onlinePaymentEnabled?: boolean } } | null)?.checkout;
      setCounts({
        products: products.count ?? 0,
        categories: categories.count ?? 0,
        orders: orders.count ?? 0,
        hasDelivery: (checkout?.deliveryOptions || []).some((d) => d.enabled !== false),
        onlinePayment: !!checkout?.onlinePaymentEnabled,
      });
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, refreshKey]);

  // Re-read when the merchant comes back to the tab (e.g. after adding products elsewhere).
  useEffect(() => {
    const onFocus = () => setRefreshKey((k) => k + 1);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  const completedSteps = useMemo(() => user?.onboarding_completed_steps ?? [], [user?.onboarding_completed_steps]);

  const steps = useMemo((): OnboardingStep[] => {
    const c = counts || { products: 0, categories: 0, orders: 0, hasDelivery: false, onlinePayment: false };

    if (isDraft) {
      return [
        {
          id: 'setup_wizard',
          title: 'Monte sua vitrine',
          description: 'Nome, link, logo, capa e cores, com a vitrine aparecendo ao lado',
          completed: completedSteps.includes(SETUP_WIZARD_STEP) && !!user?.slug,
          actionLabel: 'Abrir assistente',
          href: '/dashboard/criar-vitrine',
        },
        {
          id: 'first_product',
          title: 'Cadastre seu primeiro produto',
          description: 'Foto, nome e preço já bastam',
          completed: c.products >= 1,
          actionLabel: 'Adicionar produto',
          href: '/dashboard/listings?dica=first_product',
        },
        {
          id: 'five_products',
          title: `Chegue a ${FIVE} produtos`,
          description: 'Vitrines com mais opções recebem mais pedidos',
          completed: c.products >= FIVE,
          actionLabel: 'Adicionar mais',
          href: '/dashboard/listings?dica=five_products',
          progress: { current: Math.min(c.products, FIVE), target: FIVE },
        },
        {
          id: 'categories',
          title: 'Organize em categorias',
          description: 'Ajuda o cliente a achar o que procura',
          completed: c.categories >= 1,
          actionLabel: 'Criar categoria',
          href: '/dashboard/categories?dica=categories',
        },
        {
          id: 'publish',
          title: 'Publique sua vitrine',
          description: 'Seus clientes passam a ver a loja e mandar pedidos',
          completed: false,
          actionLabel: 'Publicar vitrine',
        },
      ];
    }

    const grow: OnboardingStep[] = [
      {
        id: 'instagram_bio',
        title: 'Coloque o link na bio do Instagram',
        description: 'É de onde vem a maioria das visitas',
        completed: completedSteps.includes('instagram_bio'),
        actionLabel: 'Copiar link',
        manual: true,
        href: '/dashboard?dica=instagram_bio',
      },
      {
        id: 'share',
        title: 'Mande a vitrine para seus clientes',
        description: 'Envie o link no WhatsApp e nos grupos',
        completed: completedSteps.includes('share'),
        actionLabel: 'Compartilhar no WhatsApp',
        manual: true,
      },
      {
        id: 'delivery',
        title: 'Configure a entrega',
        description: 'Retirada, entrega local ou envio pelos Correios',
        completed: c.hasDelivery,
        actionLabel: 'Configurar',
        href: '/dashboard/settings?tab=shipping&dica=delivery',
      },
    ];
    if (platformPaymentsEnabled) {
      grow.push({
        id: 'online_payment',
        title: 'Receba por Pix e cartão',
        description: 'Conecte o Mercado Pago e venda online',
        completed: c.onlinePayment,
        actionLabel: 'Conectar',
        href: '/dashboard/settings?tab=payment&dica=online_payment',
      });
    }
    grow.push({
      id: 'first_order',
      title: 'Receba seu primeiro pedido',
      description: 'Ele aparece em Vendas › Pedidos',
      completed: c.orders >= 1,
      actionLabel: 'Ver pedidos',
      href: '/dashboard/orders',
    });
    return grow;
  }, [counts, isDraft, completedSteps, user?.slug, platformPaymentsEnabled]);

  const completedCount = steps.filter((s) => s.completed).length;
  const totalSteps = steps.length;
  const progressPercent = totalSteps ? Math.round((completedCount / totalSteps) * 100) : 0;
  const allStepsDone = steps.every((s) => s.completed);

  // Persist data-detected completions (keeps the admin view and history consistent).
  const persistedRef = useRef<string>('');
  useEffect(() => {
    if (!user?.id || loading) return;
    const detected = steps.filter((s) => s.completed && !s.manual && !completedSteps.includes(s.id)).map((s) => s.id);
    if (detected.length === 0) return;
    const key = detected.join(',');
    if (persistedRef.current === key) return;
    persistedRef.current = key;
    supabase
      .from('users')
      .update({ onboarding_completed_steps: [...completedSteps, ...detected] })
      .eq('id', user.id)
      .then(() => {});
  }, [steps, completedSteps, user?.id, loading]);

  const isVisible = useMemo(() => {
    if (!user || user.role !== 'corretor') return false;
    if (allStepsDone) return false;
    // The "comece a vender" guide is for new accounts only: established merchants
    // (some in their second year) kept seeing it because the manual steps were never ticked.
    // Draft stores still see the "monte sua vitrine" guide until they publish.
    if (!isDraft && isPastGuideWindow(user.created_at)) return false;
    return true;
  }, [user, allStepsDone, isDraft]);

  const isDismissed = user?.onboarding_dismissed ?? false;

  const completeStep = useCallback(
    async (stepId: OnboardingStepId) => {
      if (!user?.id || completedSteps.includes(stepId)) return;
      await supabase
        .from('users')
        .update({ onboarding_completed_steps: [...completedSteps, stepId] })
        .eq('id', user.id);
      await refreshUser();
    },
    [user?.id, completedSteps, refreshUser]
  );

  const toggleDismissed = useCallback(async () => {
    if (!user?.id) return;
    await supabase.from('users').update({ onboarding_dismissed: !isDismissed }).eq('id', user.id);
    await refreshUser();
  }, [user?.id, isDismissed, refreshUser]);

  const refresh = useCallback(() => setRefreshKey((k) => k + 1), []);

  return {
    steps,
    phase: isDraft ? 'build' : 'grow',
    completedCount,
    totalSteps,
    progressPercent,
    isVisible,
    isDismissed,
    allPracticalStepsDone: allStepsDone,
    loading,
    completeStep,
    toggleDismissed,
    refresh,
  };
}
