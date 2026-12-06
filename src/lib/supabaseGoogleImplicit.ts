import { createClient } from '@supabase/supabase-js';

// Used ONLY to start the merchant "Entrar com Google" redirect, with the
// implicit flow instead of PKCE.
//
// Why: PKCE stores a code_verifier in this browser before going to Google and
// needs it again on the way back. Inside WhatsApp/Instagram's embedded browser
// on iOS that storage often doesn't survive the trip (the return lands in a
// different or wiped browser context), so the code can't be exchanged and the
// login silently ends with no session. The implicit flow needs nothing stored
// beforehand: Supabase sends the session itself back in the URL hash
// (#access_token=...&refresh_token=...), so whichever browser receives the
// callback can log in.
//
// This client never holds a session (persistSession: false, own storageKey):
// it only builds the redirect URL. The tokens it brings back are captured by
// earlyMerchantOAuthCapture.ts and handed to the regular merchant `supabase`
// client (still PKCE for everything else) via setSession in AuthCallbackPage.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

const FALLBACK_URL = 'https://placeholder.supabase.co';
const FALLBACK_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBsYWNlaG9sZGVyIiwicm9sZSI6ImFub24iLCJpYXQiOjE2MDAwMDAwMDAsImV4cCI6MjAwMDAwMDAwMH0.placeholder';

export const supabaseGoogleImplicit = createClient(supabaseUrl || FALLBACK_URL, supabaseAnonKey || FALLBACK_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
    storageKey: 'vitrineturbo-google-implicit',
    flowType: 'implicit',
  },
});
