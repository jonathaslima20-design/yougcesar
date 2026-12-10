import { supabase } from '@/lib/supabase';
import { getCookiePreferences, COOKIE_CONSENT_EVENT } from '@/lib/cookieConsent';

declare global {
  interface Window {
    gtag: (...args: any[]) => void;
    dataLayer: any[];
  }
}

/**
 * VitrineTurbo's own Google Ads tag (AW-…) and its conversion actions, read from
 * landing_tracking_config. Loaded once and shared by the snippet and every
 * conversion call, so a conversion fired right after a page change (signup →
 * navigate) still goes out even if the snippet hasn't finished loading: gtag()
 * queues into dataLayer until gtag.js arrives.
 */
export interface GoogleAdsConfig {
  tagId: string;
  cadastroId: string;
  checkoutId: string;
  purchaseId: string;
  storefrontId: string;
}

let configPromise: Promise<GoogleAdsConfig | null> | null = null;

export function loadGoogleAdsConfig(): Promise<GoogleAdsConfig | null> {
  if (!configPromise) {
    configPromise = (async () => {
      const { data, error } = await supabase
        .from('landing_tracking_config')
        .select('*')
        .maybeSingle();
      if (error || !data?.google_ads_enabled || !data.google_ads_tag_id) return null;
      return {
        tagId: data.google_ads_tag_id,
        cadastroId: data.google_ads_cadastro_id || '',
        checkoutId: data.google_ads_checkout_id || '',
        purchaseId: data.google_ads_purchase_id || '',
        storefrontId: data.google_ads_storefront_id || '',
      };
    })().catch(() => null);
  }
  return configPromise;
}

/** Consent Mode v2 state from the cookie banner: only an explicit "no" to marketing denies. */
function adConsentState(): 'granted' | 'denied' {
  const prefs = getCookiePreferences();
  return prefs && !prefs.marketing ? 'denied' : 'granted';
}

let initializedTagId: string | null = null;

/** Defines gtag, sets consent defaults, loads gtag.js and configures the Ads tag (once). */
export function ensureGoogleAdsTag(tagId: string): void {
  if (typeof window === 'undefined' || initializedTagId === tagId) return;
  initializedTagId = tagId;

  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== 'function') {
    // Must push the `arguments` object itself — gtag.js ignores plain arrays.
    window.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer.push(arguments);
    };
  }

  const state = adConsentState();
  window.gtag('consent', 'default', {
    ad_storage: state,
    ad_user_data: state,
    ad_personalization: state,
    analytics_storage: state,
  });

  if (!document.getElementById('google-ads-gtag-lib')) {
    const lib = document.createElement('script');
    lib.id = 'google-ads-gtag-lib';
    lib.async = true;
    lib.src = `https://www.googletagmanager.com/gtag/js?id=${tagId}`;
    document.head.appendChild(lib);
  }

  window.gtag('js', new Date());
  window.gtag('config', tagId, { allow_enhanced_conversions: true });
  window.addEventListener(COOKIE_CONSENT_EVENT, updateGoogleAdsConsent);
}

/** Called by the cookie banner whenever the visitor saves a choice. */
export function updateGoogleAdsConsent(): void {
  if (typeof window === 'undefined' || typeof window.gtag !== 'function') return;
  const state = adConsentState();
  window.gtag('consent', 'update', {
    ad_storage: state,
    ad_user_data: state,
    ad_personalization: state,
    analytics_storage: state,
  });
}

async function fireConversion(
  pick: (c: GoogleAdsConfig) => string,
  params: { value?: number; transactionId?: string; email?: string } = {}
): Promise<void> {
  try {
    const config = await loadGoogleAdsConfig();
    const label = config ? pick(config) : '';
    if (!config || !label) return;
    ensureGoogleAdsTag(config.tagId);

    // Enhanced conversions: gtag hashes the e-mail (SHA-256) before it leaves the browser.
    if (params.email) {
      window.gtag('set', 'user_data', { email: params.email.trim().toLowerCase() });
    }

    window.gtag('event', 'conversion', {
      send_to: `${config.tagId}/${label}`,
      // No value → Google Ads applies the action's default value (set in the panel).
      ...(params.value !== undefined ? { value: params.value, currency: 'BRL' } : {}),
      ...(params.transactionId ? { transaction_id: params.transactionId } : {}),
    });
  } catch (e) {
    console.warn('[googleAds] conversion not sent:', e);
  }
}

/** Account created (email form or Google signup). */
export function trackGoogleAdsSignup(email?: string) {
  void fireConversion((c) => c.cadastroId, { email });
}

/** Finished the store setup wizard ("vitrine pronta"). */
export function trackGoogleAdsStorefrontReady(email?: string) {
  void fireConversion((c) => c.storefrontId, { email });
}

/** Clicked a plan to go to checkout. */
export function trackGoogleAdsBeginCheckout(value: number) {
  void fireConversion((c) => c.checkoutId, { value });
}

/**
 * Plan paid. transactionId must be unique per payment (the mp_payments id) —
 * Google drops later conversions that reuse an id, so it also dedupes the
 * Pix polling + realtime double fire.
 */
export function trackGoogleAdsPurchase(value: number, transactionId: string, email?: string) {
  void fireConversion((c) => c.purchaseId, { value, transactionId, email });
}
