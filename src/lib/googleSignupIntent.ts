// Remembers which screen started the merchant Google flow, so /auth/callback
// knows where to send the person if Google fails on the way back: a failed
// signup goes to the email form on the register page instead of a dead-end
// /login. localStorage (not sessionStorage) because some in-app browsers open
// the Google return in a fresh tab. Expires so a stale click can't steer a
// later unrelated callback.
const KEY = 'vitrineturbo_google_intent';
const MAX_AGE_MS = 30 * 60 * 1000;

export type GoogleIntent = 'signup' | 'login';

export interface StoredGoogleIntent {
  intent: GoogleIntent;
  /** Page the flow started on (keeps the /es, /en, /pt locale prefix). */
  path: string;
}

export function setGoogleIntent(intent: GoogleIntent): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ intent, path: window.location.pathname, at: Date.now() }));
  } catch {
    /* storage unavailable: callback falls back to /login */
  }
}

/** Reads and clears the stored intent. */
export function takeGoogleIntent(): StoredGoogleIntent | null {
  try {
    const raw = localStorage.getItem(KEY);
    localStorage.removeItem(KEY);
    if (!raw) return null;
    const { intent, path, at } = JSON.parse(raw) as StoredGoogleIntent & { at: number };
    if (Date.now() - at > MAX_AGE_MS) return null;
    if (intent !== 'signup' && intent !== 'login') return null;
    // Only same-site relative paths: never navigate to whatever was stored.
    const safePath = typeof path === 'string' && /^\/[A-Za-z0-9/_-]*$/.test(path) ? path : '/register';
    return { intent, path: safePath };
  } catch {
    return null;
  }
}

/** Query /register reads to open the email form with the "Google failed" notice. */
export const GOOGLE_FAILED_QUERY = '?metodo=email&erro=google';
