import type { ReactNode } from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router-dom';
import { StoreAuthShell } from '@/components/buyer/StoreAuthShell';

// Store context for the buyer auth pages: /:slug/conta/entrar (new, branded)
// or the legacy /conta/entrar?loja=slug — both render the same page.
export function useBuyerAuthRouteContext(defaultPath: (slug?: string) => string) {
  const params = useParams<{ slug?: string }>();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const storeSlug = params.slug || searchParams.get('loja') || undefined;
  const redirectTo =
    (location.state as { from?: string } | null)?.from || searchParams.get('from') || defaultPath(storeSlug);
  return { storeSlug, redirectTo };
}

// With a store: the store-branded shell. Without one (old platform-wide
// links): a plain centered page.
export function BuyerAuthFrame({ storeSlug, children }: { storeSlug?: string; children: ReactNode }) {
  if (storeSlug) return <StoreAuthShell storeSlug={storeSlug}>{children}</StoreAuthShell>;
  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-background">
      <div className="w-full max-w-md">{children}</div>
    </div>
  );
}
