import { getStoredUser, isAuthenticated } from '@/lib/auth/simpleAuth';

/**
 * Who gets to see a public storefront (CorretorPage and the product page).
 *
 * - `live`: the store is open to everyone.
 * - `draft_owner`: the store has never been paid for (plan_status 'inactive'), and the
 *   viewer is its own logged-in owner (or an admin). They see the real storefront plus a "rascunho"
 *   bar, so they can build the store before paying ("pague para publicar").
 * - `draft`: same store, seen by anyone else. It shows "Loja em construção" instead
 *   of the catalog, so an unpaid store can't take orders or be shared.
 * - `unavailable`: blocked, suspended, expired, trial ended, or the paid period is
 *   more than 2 days overdue.
 */
export type StorefrontAvailability = 'live' | 'draft_owner' | 'draft' | 'unavailable';

interface StoreForAvailability {
  id: string;
  plan_status?: string | null;
  is_blocked?: boolean | null;
  subscription_end_date?: string | null;
}

const OVERDUE_GRACE_DAYS = 2;

function isSubscriptionOverdue(store: StoreForAvailability): boolean {
  if (store.plan_status !== 'active' || !store.subscription_end_date) return false;
  const graceCutoff = new Date();
  graceCutoff.setDate(graceCutoff.getDate() - OVERDUE_GRACE_DAYS);
  return new Date(store.subscription_end_date) < graceCutoff;
}

export function isStoreOwnerViewing(storeOwnerId: string | null | undefined): boolean {
  if (typeof window === 'undefined' || !storeOwnerId) return false;
  if (!isAuthenticated()) return false;
  const viewer = getStoredUser();
  // Admins see draft stores too (support, Admin › Lojas em rascunho).
  return viewer?.id === storeOwnerId || viewer?.role === 'admin';
}

export function getStorefrontAvailability(store: StoreForAvailability): StorefrontAvailability {
  const status = store.plan_status;
  if (
    store.is_blocked ||
    status === 'expired' ||
    status === 'suspended' ||
    status === 'trial_expired' ||
    isSubscriptionOverdue(store)
  ) {
    return 'unavailable';
  }
  if (status === 'inactive') {
    return isStoreOwnerViewing(store.id) ? 'draft_owner' : 'draft';
  }
  return 'live';
}

export const VIEW_AS_CUSTOMER_PARAM = 'ver';
export const VIEW_AS_CUSTOMER_VALUE = 'cliente';

/** The owner asked to see their draft store the way a visitor does (`?ver=cliente`). */
export function isViewingAsCustomer(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get(VIEW_AS_CUSTOMER_PARAM) === VIEW_AS_CUSTOMER_VALUE;
}
