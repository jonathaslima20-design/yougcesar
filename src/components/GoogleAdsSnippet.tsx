import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { isPlatformPath } from '@/lib/platformRoutes';
import { ensureGoogleAdsTag, loadGoogleAdsConfig } from '@/lib/googleAdsEvents';

// VitrineTurbo's own Google Ads tag. Like MetaPixel, loaded only on the
// platform's own pages, never on merchant storefronts or custom domains: there
// it would add the merchants' shoppers to VitrineTurbo's remarketing audiences
// and feed their visits into our bidding.
export default function GoogleAdsSnippet({ isCustomDomain = false }: { isCustomDomain?: boolean }) {
  const { pathname } = useLocation();
  const shouldLoad = !isCustomDomain && isPlatformPath(pathname);

  useEffect(() => {
    if (!shouldLoad) return;
    let cancelled = false;
    loadGoogleAdsConfig().then((config) => {
      if (!cancelled && config) ensureGoogleAdsTag(config.tagId);
    });
    return () => { cancelled = true; };
  }, [shouldLoad]);

  return null;
}
