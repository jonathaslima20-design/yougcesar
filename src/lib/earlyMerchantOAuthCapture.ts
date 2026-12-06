// Must be imported first in main.tsx, before any module that constructs a
// Supabase client. The merchant Google login now uses the implicit flow (see
// supabaseGoogleImplicit.ts), so /auth/callback comes back with the session in
// the URL hash. The merchant `supabase` client is PKCE with
// detectSessionInUrl: true: if it saw that hash it would reject it as "Not a
// valid PKCE flow url" and wipe the session. So the hash is moved out of the
// URL here, before that client exists, and AuthCallbackPage hands the tokens
// to it with setSession.
export const MERCHANT_OAUTH_HASH_KEY = 'vitrineturbo_merchant_oauth_hash';

if (window.location.pathname === '/auth/callback' && window.location.hash.length > 1) {
  const params = new URLSearchParams(window.location.hash.slice(1));
  if (params.has('access_token') || params.has('error') || params.has('error_description')) {
    sessionStorage.setItem(MERCHANT_OAUTH_HASH_KEY, window.location.hash.slice(1));
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  }
}
