import { supabase } from '../supabase';
import { supabaseGoogleImplicit } from '../supabaseGoogleImplicit';
import type { User } from '@/types';
import type { AttributionData } from '@/lib/attribution';
import { hasWhatsAppContact } from '@/lib/utils';

// Logs informativos apenas em desenvolvimento; erros continuam sempre visíveis via console.error
const devLog = (...args: unknown[]) => {
  if (import.meta.env.DEV) console.log(...args);
};

// Pure localStorage authentication (no Supabase Auth)
export interface StoredCredentials {
  email: string;
  password: string;
  timestamp: number;
}

export interface StoredUser extends User {
  sessionId?: string;
  lastActivity?: number;
}

export interface AuthSession {
  id: string;
  user: StoredUser;
  expiresAt: number;
  isValid: boolean;
}

const STORAGE_KEYS = {
  CREDENTIALS: 'vitrineturbo_credentials',
  USER: 'vitrineturbo_user',
  SESSION: 'vitrineturbo_session',
  AUTH_STATE: 'vitrineturbo_auth_state'
} as const;

// Session duration: 7 days
const SESSION_DURATION = 7 * 24 * 60 * 60 * 1000;

/**
 * Enhanced authentication functions with localStorage persistence
 */

// Generate a simple session ID
function generateSessionId(): string {
  return `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

// Check if session is valid
function isSessionValid(session: AuthSession): boolean {
  return session.isValid && Date.now() < session.expiresAt;
}

// Store credentials for auto-login
export function storeCredentials(email: string, password: string): void {
  try {
    const credentials: StoredCredentials = {
      email,
      password,
      timestamp: Date.now()
    };
    localStorage.setItem(STORAGE_KEYS.CREDENTIALS, JSON.stringify(credentials));
    devLog('✅ Credentials stored successfully');
  } catch (error) {
    console.error('❌ Error storing credentials:', error);
  }
}

// Get stored credentials
export function getStoredCredentials(): StoredCredentials | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEYS.CREDENTIALS);
    if (!stored) return null;
    
    const credentials = JSON.parse(stored) as StoredCredentials;
    
    // Check if credentials are not too old (7 days)
    const maxAge = 7 * 24 * 60 * 60 * 1000;
    if (Date.now() - credentials.timestamp > maxAge) {
      clearStoredCredentials();
      return null;
    }
    
    return credentials;
  } catch (error) {
    console.error('❌ Error getting stored credentials:', error);
    return null;
  }
}

// Store user data with session
export function storeUser(user: StoredUser): void {
  try {
    const sessionId = generateSessionId();
    const userWithSession: StoredUser = {
      ...user,
      sessionId,
      lastActivity: Date.now()
    };
    
    localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(userWithSession));
    
    // Store session separately
    const session: AuthSession = {
      id: sessionId,
      user: userWithSession,
      expiresAt: Date.now() + SESSION_DURATION,
      isValid: true
    };
    
    localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(session));
    localStorage.setItem(STORAGE_KEYS.AUTH_STATE, 'authenticated');

    devLog('✅ User and session stored successfully');
  } catch (error) {
    console.error('❌ Error storing user:', error);
  }
}

// Get stored user
export function getStoredUser(): StoredUser | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEYS.USER);
    if (!stored) return null;
    
    const user = JSON.parse(stored) as StoredUser;
    
    // Validate session
    const session = getStoredSession();
    if (!session || !isSessionValid(session)) {
      clearAllStoredData();
      return null;
    }
    
    // Update last activity
    updateLastActivity();
    
    return user;
  } catch (error) {
    console.error('❌ Error getting stored user:', error);
    return null;
  }
}

// Store session info
export function storeSession(sessionData: Partial<AuthSession>): void {
  try {
    const existingSession = getStoredSession();
    const session: AuthSession = {
      id: sessionData.id || generateSessionId(),
      user: sessionData.user || existingSession?.user || {} as StoredUser,
      expiresAt: sessionData.expiresAt || (Date.now() + SESSION_DURATION),
      isValid: sessionData.isValid ?? true
    };
    
    localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(session));
    devLog('✅ Session stored successfully');
  } catch (error) {
    console.error('❌ Error storing session:', error);
  }
}

// Get stored session
export function getStoredSession(): AuthSession | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEYS.SESSION);
    if (!stored) return null;
    
    const session = JSON.parse(stored) as AuthSession;
    
    // Check if session is expired
    if (!isSessionValid(session)) {
      clearAllStoredData();
      return null;
    }
    
    return session;
  } catch (error) {
    console.error('❌ Error getting stored session:', error);
    return null;
  }
}

// Update last activity timestamp
export function updateLastActivity(): void {
  try {
    const user = localStorage.getItem(STORAGE_KEYS.USER);
    if (user) {
      const userData = JSON.parse(user) as StoredUser;
      userData.lastActivity = Date.now();
      localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(userData));
    }
  } catch (error) {
    console.error('❌ Error updating last activity:', error);
  }
}

// Check if user is authenticated
export function isAuthenticated(): boolean {
  try {
    const authState = localStorage.getItem(STORAGE_KEYS.AUTH_STATE);
    const session = getStoredSession();
    const user = getStoredUser();
    
    return authState === 'authenticated' && !!session && !!user && isSessionValid(session);
  } catch (error) {
    console.error('❌ Error checking authentication:', error);
    return false;
  }
}

// Shared post-login processing: subscription expiry check, plan name, activity log, session storage
async function enrichAndFinalizeProfile(userProfile: any): Promise<StoredUser> {
  const enrichedProfile = { ...userProfile };

  // Auto-expire users with overdue subscriptions (2-day grace period)
  if (
    enrichedProfile.plan_status === 'active' &&
    enrichedProfile.subscription_end_date &&
    enrichedProfile.role !== 'admin' &&
    enrichedProfile.role !== 'parceiro'
  ) {
    const endDate = new Date(enrichedProfile.subscription_end_date);
    const graceCutoff = new Date();
    graceCutoff.setDate(graceCutoff.getDate() - 2);
    if (endDate < graceCutoff) {
      // Check subscriptions table for an active subscription with future date before expiring
      const { data: activeSub } = await supabase
        .from('subscriptions')
        .select('next_payment_date')
        .eq('user_id', enrichedProfile.id)
        .eq('status', 'active')
        .gt('next_payment_date', new Date().toISOString().split('T')[0])
        .limit(1);

      if (activeSub && activeSub.length > 0) {
        // Sync the stale users.subscription_end_date from the subscription
        await supabase
          .from('users')
          .update({ subscription_end_date: activeSub[0].next_payment_date.split('T')[0] })
          .eq('id', enrichedProfile.id);
        enrichedProfile.subscription_end_date = activeSub[0].next_payment_date.split('T')[0];
      } else {
        await supabase
          .from('users')
          .update({ plan_status: 'expired' })
          .eq('id', enrichedProfile.id);
        enrichedProfile.plan_status = 'expired';
      }
    }
  }

  // Fetch subscription plan name if user has an active plan
  if (enrichedProfile.plan_status === 'active') {
    const { data: subscription } = await supabase
      .from('subscriptions')
      .select('plan_name')
      .eq('user_id', enrichedProfile.id)
      .eq('status', 'active')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (subscription?.plan_name) {
      enrichedProfile.subscription_plan_name = subscription.plan_name;
    }
  }

  // Update last_login_at and login_count via SECURITY DEFINER function
  // (bypasses RLS so it works regardless of users.id / auth.uid() alignment)
  supabase
    .rpc('update_user_last_login', { p_email: enrichedProfile.email })
    .then(({ error }) => {
      if (error) console.warn('⚠️ last_login_at update failed:', error.message);
    });

  enrichedProfile.last_login_at = new Date().toISOString();
  enrichedProfile.login_count = (enrichedProfile.login_count || 0) + 1;

  // Log login activity
  supabase
    .from('user_activity_logs')
    .insert({
      user_id: enrichedProfile.id,
      action: 'auth.login',
      description: 'Fez login no sistema',
      user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
    })
    .then(() => {});

  storeUser(enrichedProfile);

  return enrichedProfile;
}

// Authenticate user with email and password
export async function authenticateUser(email: string, password: string): Promise<{
  user: StoredUser | null;
  error: string | null;
}> {
  try {
    devLog('🔐 Attempting localStorage-only authentication for:', email);

    // Test Supabase connectivity before attempting authentication
    try {
      const { data: healthCheck } = await supabase.from('users').select('count').limit(1);
      devLog('✅ Supabase connectivity test passed');
    } catch (connectivityError: any) {
      console.error('❌ Supabase connectivity test failed:', connectivityError);

      if (connectivityError.message?.includes('Failed to fetch')) {
        return {
          user: null,
          error: 'Erro de conexão com o servidor. Verifique sua conexão com a internet e tente novamente.'
        };
      }

      return {
        user: null,
        error: `Erro de conectividade: ${connectivityError.message}`
      };
    }

    // Normalize email to lowercase
    const normalizedEmail = email.trim().toLowerCase();

    // Use Supabase's native authentication
    const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password: password
    });

    if (authError) {
      console.error('🔐 Authentication error:', authError);

      // Handle specific authentication errors
      if (authError.message?.includes('Failed to fetch')) {
        return {
          user: null,
          error: 'Erro de conexão durante a autenticação. Verifique sua conexão e tente novamente.'
        };
      }

      // For admin users, provide more diagnostic info
      devLog('🔐 Checking if this is an admin account for diagnostics...');

      // Special handling for admin accounts - check if they exist in users table
      if (normalizedEmail.includes('admin') || normalizedEmail.includes('jonathas')) {
        const { data: adminUser } = await supabase
          .from('users')
          .select('*')
          .eq('email', normalizedEmail)
          .maybeSingle();

        if (adminUser) {
          devLog('⚠️ Admin user found in database but auth failed. This may be a Supabase Auth sync issue.');
          devLog('📋 Admin user details:', { id: adminUser.id, email: adminUser.email, role: adminUser.role });
        }
      }

      if (authError.message?.includes('Invalid login credentials')) {
        return { user: null, error: 'E-mail ou senha incorretos' };
      }

      return { user: null, error: authError.message || 'E-mail ou senha incorretos' };
    }

    if (!authData.user) {
      return { user: null, error: 'E-mail ou senha incorretos' };
    }

    // Get user profile from users table
    const { data: userProfile, error: profileError } = await supabase
      .from('users')
      .select('*')
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (profileError || !userProfile) {
      console.error('🔐 Profile fetch error:', profileError);

      if (profileError?.message?.includes('Failed to fetch')) {
        return {
          user: null,
          error: 'Erro de conexão ao buscar perfil. Tente novamente.'
        };
      }

      return { user: null, error: profileError?.message || 'Erro ao buscar perfil do usuário' };
    }

    // Check if user is blocked
    if (userProfile.is_blocked) {
      return { user: null, error: 'BLOCKED_USER' };
    }

    // Store credentials for future auto-login (with normalized email)
    storeCredentials(normalizedEmail, password);

    const enrichedProfile = await enrichAndFinalizeProfile(userProfile);

    devLog('✅ Supabase authentication successful');
    return { user: enrichedProfile, error: null };

  } catch (error: any) {
    console.error('❌ Authentication error:', error);

    // Handle network/fetch errors specifically
    if (error.message?.includes('Failed to fetch')) {
      return {
        user: null,
        error: 'Erro de conexão com o servidor. Verifique sua conexão com a internet e tente novamente.'
      };
    }

    return { user: null, error: error.message || 'Erro inesperado na autenticação' };
  }
}

const TERMS_VERSION = '2026-05-28';
const PRIVACY_VERSION = '2026-05-28';

// Register new user
const TRIAL_DAYS = 15;

export async function registerUser(
  email: string,
  password: string,
  userData: {
    name: string;
    owner_name?: string;
    niche_type?: string;
    country_code?: string;
    whatsapp?: string;
    accepted_terms?: boolean;
    referral_code?: string;
    /** Came through a referrer's 15-day trial link (?ref=CODE&teste=15), not the direct one. */
    trial_signup?: boolean;
    attribution?: AttributionData;
  }
): Promise<{
  user: StoredUser | null;
  error: string | null;
}> {
  try {
    devLog('📝 Attempting Supabase registration for:', email);

    // Normalize email to lowercase
    const normalizedEmail = email.trim().toLowerCase();

    // Check if email already exists in users table
    const { data: existingUser, error: checkError } = await supabase
      .from('users')
      .select('id, email')
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (checkError) {
      console.error('📝 Error checking for existing email:', checkError);
      return { user: null, error: 'Erro ao verificar e-mail' };
    }

    if (existingUser) {
      devLog('📝 Email already exists:', normalizedEmail);
      return { user: null, error: 'EMAIL_ALREADY_EXISTS' };
    }

    // Use Supabase's native authentication for registration
    const { data: authData, error: authError } = await supabase.auth.signUp({
      email: normalizedEmail,
      password: password
    });

    if (authError) {
      console.error('📝 Registration error:', authError);
      if (authError.message.includes('already registered') ||
          authError.message.includes('already in use') ||
          authError.message.includes('Email already exists')) {
        // The users-table check above found no profile, so this login exists
        // without a store account: typically a Google signup that broke on the
        // way back. Distinct code so the register page can offer a way out.
        return { user: null, error: 'EMAIL_PENDING_SIGNUP' };
      }
      return { user: null, error: authError.message || 'Erro ao criar conta' };
    }

    if (!authData.user) {
      return { user: null, error: 'Erro ao criar usuário' };
    }

    // Create user profile in the users table
    devLog('📝 Creating user with WhatsApp:', userData.whatsapp);

    // Resolve referral code to referrer user ID
    let referredBy: string | null = null;
    let managedByPartnerId: string | null = null;
    if (userData.referral_code) {
      const { data: referrer } = await supabase
        .from('users')
        .select('id, role')
        .eq('referral_code', userData.referral_code)
        .maybeSingle();
      if (referrer) {
        referredBy = referrer.id;
        // A signup through a partner's referral link also falls under that
        // partner's management scope (Partners panel "meus usuários"),
        // separate from the money-referral `referred_by` linkage above.
        if (referrer.role === 'partner') {
          managedByPartnerId = referrer.id;
        }
      }
    }

    const now = new Date().toISOString();
    // A trial signup only takes effect when the ref code actually resolved to a
    // referrer above — the ?teste=15 param alone (no valid ref) can't grant a trial.
    const isTrialSignup = !!referredBy && !!userData.trial_signup;
    const trialFields = isTrialSignup
      ? { plan_status: 'trial' as const, trial_ends_at: new Date(Date.now() + TRIAL_DAYS * 24 * 60 * 60 * 1000).toISOString() }
      : { plan_status: 'inactive' as const };
    // insert, not upsert: the existing-email check above already rejected known
    // duplicates, and if a row we can't see (RLS) or a concurrent signup exists, this
    // must fail instead of silently overwriting its plan_status/role/billing.
    const { data: userProfile, error: createError } = await supabase
      .from('users')
      .insert({
        id: authData.user.id,
        email: normalizedEmail,
        name: userData.name,
        owner_name: userData.owner_name || null,
        niche_type: userData.niche_type || 'diversos',
        country_code: userData.country_code || '55',
        whatsapp: userData.whatsapp || null,
        role: 'corretor',
        is_blocked: false,
        ...trialFields,
        created_at: now,
        ...(referredBy ? { referred_by: referredBy } : {}),
        ...(managedByPartnerId ? { managed_by_partner_id: managedByPartnerId } : {}),
        ...(userData.accepted_terms ? {
          accepted_terms_at: now,
          accepted_privacy_policy_at: now,
          terms_version: TERMS_VERSION,
          privacy_policy_version: PRIVACY_VERSION,
        } : {}),
        ...(userData.attribution || {}),
      })
      .select()
      .single();

    if (createError || !userProfile) {
      console.error('📝 User creation error:', createError);
      return { user: null, error: 'Erro ao criar usuário' };
    }

    // Enable inventory control by default for new users
    await supabase
      .from('user_storefront_settings')
      .upsert({ user_id: userProfile.id, settings: { enableInventory: true } }, { onConflict: 'user_id' });

    // Record first access at registration time
    supabase
      .rpc('update_user_last_login', { p_email: normalizedEmail })
      .then(({ error }) => {
        if (error) console.warn('⚠️ last_login_at update on register failed:', error.message);
      });

    supabase
      .from('user_activity_logs')
      .insert({
        user_id: userProfile.id,
        action: 'auth.register',
        description: 'Criou conta no sistema',
        user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
      })
      .then(({ error }) => {
        if (error) console.error('⚠️ auth.register activity log failed:', error.message, error);
      });

    userProfile.last_login_at = new Date().toISOString();
    userProfile.login_count = 1;

    // Store credentials and user data (with normalized email)
    storeCredentials(normalizedEmail, password);
    storeUser(userProfile);

    devLog('✅ Supabase registration successful');
    return { user: userProfile, error: null };

  } catch (error: any) {
    console.error('❌ Registration error:', error);
    return { user: null, error: error.message || 'Erro inesperado no registro' };
  }
}

// Start Google OAuth flow (redirects the browser to Google, then back to /auth/callback).
// Implicit flow on purpose — see supabaseGoogleImplicit.ts (iOS in-app browsers
// lose the PKCE code_verifier on the way back).
export async function signInWithGoogle(): Promise<{ error: string | null }> {
  try {
    const referralCode = localStorage.getItem('vitrineturbo_ref_code');
    const { error } = await supabaseGoogleImplicit.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/auth/callback${referralCode ? `?ref=${encodeURIComponent(referralCode)}` : ''}`,
      },
    });

    if (error) {
      return { error: error.message };
    }

    return { error: null };
  } catch (error: any) {
    return { error: error.message || 'Erro ao iniciar login com Google' };
  }
}

export interface PendingGoogleAuth {
  id: string;
  email: string;
  fullName?: string;
}

// Resolve whatever Supabase Auth session currently exists (from Google OAuth or an admin
// impersonation magic link) into this app's own localStorage-based session.
// Returns needsProfile+pendingAuth when this account has no matching users row yet.
export async function resolveActiveSession(): Promise<{
  user: StoredUser | null;
  error: string | null;
  needsProfile?: boolean;
  pendingAuth?: PendingGoogleAuth;
}> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user?.email) {
      return { user: null, error: 'Sessão não encontrada' };
    }

    const normalizedEmail = session.user.email.trim().toLowerCase();

    const { data: userProfile, error: profileError } = await supabase
      .from('users')
      .select('*')
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (profileError) {
      return { user: null, error: profileError.message };
    }

    if (!userProfile) {
      return {
        user: null,
        error: null,
        needsProfile: true,
        pendingAuth: {
          id: session.user.id,
          email: normalizedEmail,
          fullName: session.user.user_metadata?.full_name || session.user.user_metadata?.name,
        },
      };
    }

    if (userProfile.is_blocked) {
      return { user: null, error: 'BLOCKED_USER' };
    }

    // Defensive check: a corretor profile missing WhatsApp was never finished through
    // registerUser()/completeGoogleProfile() (both require it). Route back to complete
    // the profile instead of letting an incomplete signup straight into the dashboard.
    // A seller in WhatsApp "link" mode has whatsapp = null ON PURPOSE (only the link is
    // stored), so checking the number alone sent every paying link-mode seller to the
    // signup form — where submitting used to reset their plan to 'inactive'.
    if (userProfile.role === 'corretor' && !hasWhatsAppContact(userProfile)) {
      return {
        user: null,
        error: null,
        needsProfile: true,
        pendingAuth: {
          id: userProfile.id,
          email: normalizedEmail,
          fullName: userProfile.owner_name || userProfile.name,
        },
      };
    }

    const enrichedProfile = await enrichAndFinalizeProfile(userProfile);
    return { user: enrichedProfile, error: null };
  } catch (error: any) {
    return { user: null, error: error.message || 'Erro ao processar login com Google' };
  }
}

// Create the users row for a first-time Google sign-in, after the user completes the missing profile fields
export async function completeGoogleProfile(
  authUserId: string,
  email: string,
  userData: {
    name: string;
    owner_name?: string;
    country_code?: string;
    whatsapp: string;
    accepted_terms: boolean;
    referral_code?: string;
    /** Came through a referrer's 15-day trial link (?ref=CODE&teste=15), not the direct one. */
    trial_signup?: boolean;
    attribution?: AttributionData;
  },
  /** How the login was made: shown in the account's activity log. */
  source: 'google' | 'email_code' = 'google'
): Promise<{ user: StoredUser | null; error: string | null }> {
  try {
    const normalizedEmail = email.trim().toLowerCase();

    let referredBy: string | null = null;
    let managedByPartnerId: string | null = null;
    if (userData.referral_code) {
      const { data: referrer } = await supabase
        .from('users')
        .select('id, role')
        .eq('referral_code', userData.referral_code)
        .maybeSingle();
      if (referrer) {
        referredBy = referrer.id;
        if (referrer.role === 'partner') {
          managedByPartnerId = referrer.id;
        }
      }
    }

    const now = new Date().toISOString();

    // A row can already exist here (corretor saved without WhatsApp, e.g. created
    // by an admin or an older signup). Never reset its plan/role/billing: only
    // fill in the profile fields this form collects.
    const { data: existingRow } = await supabase
      .from('users')
      .select('id')
      .eq('email', normalizedEmail)
      .maybeSingle();

    const termsFields = userData.accepted_terms ? {
      accepted_terms_at: now,
      accepted_privacy_policy_at: now,
      terms_version: TERMS_VERSION,
      privacy_policy_version: PRIVACY_VERSION,
    } : {};

    let userProfile: any;
    let createError: any;

    if (existingRow) {
      ({ data: userProfile, error: createError } = await supabase
        .from('users')
        .update({
          name: userData.name,
          owner_name: userData.owner_name || null,
          country_code: userData.country_code || '55',
          whatsapp: userData.whatsapp,
          ...termsFields,
        })
        .eq('id', existingRow.id)
        .select()
        .single());
    } else {
      // Same rule as registerUser(): the trial only applies when the ref code
      // actually resolved to a referrer, never from the ?teste=15 param alone.
      const isTrialSignup = !!referredBy && !!userData.trial_signup;
      const trialFields = isTrialSignup
        ? { plan_status: 'trial' as const, trial_ends_at: new Date(Date.now() + TRIAL_DAYS * 24 * 60 * 60 * 1000).toISOString() }
        : { plan_status: 'inactive' as const };

      ({ data: userProfile, error: createError } = await supabase
        .from('users')
        .upsert({
          id: authUserId,
          email: normalizedEmail,
          name: userData.name,
          owner_name: userData.owner_name || null,
          niche_type: 'diversos',
          country_code: userData.country_code || '55',
          whatsapp: userData.whatsapp,
          role: 'corretor',
          is_blocked: false,
          ...trialFields,
          created_at: now,
          ...(referredBy ? { referred_by: referredBy } : {}),
          ...(managedByPartnerId ? { managed_by_partner_id: managedByPartnerId } : {}),
          ...termsFields,
          ...(userData.attribution || {}),
        }, {
          onConflict: 'email'
        })
        .select()
        .single());
    }

    if (createError || !userProfile) {
      console.error('📝 Google profile creation error:', createError);
      return { user: null, error: 'Erro ao criar usuário' };
    }

    await supabase
      .from('user_storefront_settings')
      .upsert({ user_id: userProfile.id, settings: { enableInventory: true } }, { onConflict: 'user_id' });

    supabase
      .rpc('update_user_last_login', { p_email: normalizedEmail })
      .then(({ error }) => {
        if (error) console.warn('⚠️ last_login_at update on Google register failed:', error.message);
      });

    supabase
      .from('user_activity_logs')
      .insert({
        user_id: userProfile.id,
        action: 'auth.register',
        description: source === 'google'
          ? 'Criou conta no sistema via Google'
          : 'Criou conta no sistema via e-mail (após falha no Google)',
        user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
      })
      .then(({ error }) => {
        if (error) console.error('⚠️ auth.register (Google) activity log failed:', error.message, error);
      });

    userProfile.last_login_at = now;
    userProfile.login_count = 1;

    storeUser(userProfile);

    devLog('✅ Google registration successful');
    return { user: userProfile, error: null };
  } catch (error: any) {
    console.error('❌ Google registration error:', error);
    return { user: null, error: error.message || 'Erro inesperado no cadastro' };
  }
}

// ── Pending signup (login exists, store profile doesn't) ──────────────────────
// Unblocks an email whose Google signup broke on the way back: the person
// proves they own the address with a 6-digit code, then the password they typed
// is set on that existing login and the profile is created. Only reachable with
// MERCHANT_EMAIL_CODE_ENABLED (needs the project's own SMTP to deliver codes).

export async function sendPendingSignupCode(email: string): Promise<{ error: string | null }> {
  const { error } = await supabase.auth.signInWithOtp({
    email: email.trim().toLowerCase(),
    options: { shouldCreateUser: false },
  });
  if (error) {
    console.error('📝 Pending signup code send error:', error);
    return { error: 'Não foi possível enviar o código agora. Tente novamente em alguns minutos.' };
  }
  return { error: null };
}

export async function finishPendingSignup(
  email: string,
  code: string,
  password: string,
  userData: Parameters<typeof completeGoogleProfile>[2]
): Promise<{ user: StoredUser | null; error: string | null }> {
  const normalizedEmail = email.trim().toLowerCase();
  const { data, error: verifyError } = await supabase.auth.verifyOtp({
    email: normalizedEmail,
    token: code.trim(),
    type: 'email',
  });
  if (verifyError || !data.user) {
    return { user: null, error: 'Código inválido ou expirado.' };
  }

  const { error: passwordError } = await supabase.auth.updateUser({ password });
  if (passwordError) {
    console.error('📝 Pending signup password error:', passwordError);
    return { user: null, error: 'Não foi possível salvar a senha. Tente novamente.' };
  }

  const result = await completeGoogleProfile(data.user.id, normalizedEmail, userData, 'email_code');
  if (result.user) storeCredentials(normalizedEmail, password);
  return result;
}

const LAST_LOGIN_DEBOUNCE_MS = 60 * 60 * 1000; // 1 hour

// Auto-login using stored credentials
export async function autoLogin(): Promise<{
  user: StoredUser | null;
  error: string | null;
}> {
  try {
    // Check if already authenticated
    if (isAuthenticated()) {
      const user = getStoredUser();
      if (user) {
        devLog('✅ User already authenticated from localStorage');

        // Debounced last_login_at update so admin panel reflects recent activity
        const lastRecorded = user.last_login_at ? new Date(user.last_login_at).getTime() : 0;
        if (Date.now() - lastRecorded > LAST_LOGIN_DEBOUNCE_MS && user.email) {
          supabase
            .rpc('update_user_last_login', { p_email: user.email })
            .then(({ error }) => {
              if (error) console.warn('⚠️ last_login_at debounce update failed:', error.message);
            });
          user.last_login_at = new Date().toISOString();
          user.login_count = (user.login_count || 0) + 1;
          storeUser(user);
        }

        return { user, error: null };
      }
    }
    
    // Try to get stored credentials
    const credentials = getStoredCredentials();
    if (!credentials) {
      return { user: null, error: 'No stored credentials found' };
    }
    
    devLog('🔄 Attempting auto-login with stored credentials');
    
    // Attempt authentication with stored credentials
    return await authenticateUser(credentials.email, credentials.password);
    
  } catch (error: any) {
    console.error('❌ Auto-login error:', error);
    clearAllStoredData();
    return { user: null, error: error.message || 'Erro no auto-login' };
  }
}

// Logout user
export async function logoutUser(): Promise<void> {
  try {
    devLog('🚪 Logging out user');

    const currentUser = getStoredUser();
    if (currentUser?.id) {
      supabase
        .from('user_activity_logs')
        .insert({
          user_id: currentUser.id,
          action: 'auth.logout',
          description: 'Fez logout do sistema',
        })
        .then(() => {});
    }

    // Clear all stored data
    clearAllStoredData();

    devLog('✅ User logged out successfully');
  } catch (error) {
    console.error('❌ Logout error:', error);
    // Clear storage even if there's an error
    clearAllStoredData();
  }
}

// Update user profile
export async function updateUserProfile(updates: Partial<StoredUser>): Promise<{
  user: StoredUser | null;
  error: string | null;
}> {
  try {
    const currentUser = getStoredUser();
    if (!currentUser) {
      return { user: null, error: 'Usuário não autenticado' };
    }
    
    devLog('👤 Updating user profile:', updates);
    
    // Update in Supabase
    const { error } = await supabase
      .from('users')
      .update(updates)
      .eq('id', currentUser.id);

    if (error) {
      console.error('👤 Profile update error:', error);
      return { user: null, error: error.message };
    }

    // Update stored user data
    const updatedUser = { ...currentUser, ...updates };
    storeUser(updatedUser);
    
    devLog('✅ Profile updated successfully');
    return { user: updatedUser, error: null };
    
  } catch (error: any) {
    console.error('❌ Profile update error:', error);
    return { user: null, error: error.message || 'Erro ao atualizar perfil' };
  }
}

// Clear all stored data
export function clearAllStoredData(): void {
  try {
    Object.values(STORAGE_KEYS).forEach(key => {
      localStorage.removeItem(key);
    });
    devLog('✅ All stored data cleared');
  } catch (error) {
    console.error('❌ Error clearing stored data:', error);
  }
}

// Clear only credentials
export function clearStoredCredentials(): void {
  try {
    localStorage.removeItem(STORAGE_KEYS.CREDENTIALS);
    devLog('✅ Stored credentials cleared');
  } catch (error) {
    console.error('❌ Error clearing credentials:', error);
  }
}

// Update user data in storage
export function updateStoredUser(updates: Partial<StoredUser>): void {
  try {
    const currentUser = getStoredUser();
    if (currentUser) {
      const updatedUser = { ...currentUser, ...updates };
      storeUser(updatedUser);
      devLog('✅ Stored user updated');
    }
  } catch (error) {
    console.error('❌ Error updating stored user:', error);
  }
}

// Validate and refresh session
export function validateSession(): boolean {
  try {
    const session = getStoredSession();
    if (!session || !isSessionValid(session)) {
      clearAllStoredData();
      return false;
    }
    
    // Update last activity
    updateLastActivity();
    return true;
  } catch (error) {
    console.error('❌ Session validation error:', error);
    clearAllStoredData();
    return false;
  }
}

// Get authentication state
export function getAuthState(): {
  isAuthenticated: boolean;
  user: StoredUser | null;
  session: AuthSession | null;
} {
  try {
    const isAuth = isAuthenticated();
    const user = isAuth ? getStoredUser() : null;
    const session = isAuth ? getStoredSession() : null;
    
    return {
      isAuthenticated: isAuth,
      user,
      session
    };
  } catch (error) {
    console.error('❌ Error getting auth state:', error);
    return {
      isAuthenticated: false,
      user: null,
      session: null
    };
  }
}

// Session management utilities
export function extendSession(): void {
  try {
    const session = getStoredSession();
    if (session && isSessionValid(session)) {
      session.expiresAt = Date.now() + SESSION_DURATION;
      localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(session));
      updateLastActivity();
    }
  } catch (error) {
    console.error('❌ Error extending session:', error);
  }
}

// Refresh full user profile from database
export async function refreshUserFromDB(): Promise<StoredUser | null> {
  try {
    const currentUser = getStoredUser();
    if (!currentUser || !currentUser.id) return null;

    const { data: userProfile, error } = await supabase
      .from('users')
      .select('*')
      .eq('id', currentUser.id)
      .maybeSingle();

    if (error || !userProfile) return currentUser;

    // Auto-expire users with overdue subscriptions (2-day grace period)
    if (
      userProfile.plan_status === 'active' &&
      userProfile.subscription_end_date &&
      userProfile.role !== 'admin' &&
      userProfile.role !== 'parceiro'
    ) {
      const endDate = new Date(userProfile.subscription_end_date);
      const graceCutoff = new Date();
      graceCutoff.setDate(graceCutoff.getDate() - 2);
      if (endDate < graceCutoff) {
        // Check subscriptions table for an active subscription with future date before expiring
        const { data: activeSub } = await supabase
          .from('subscriptions')
          .select('next_payment_date')
          .eq('user_id', userProfile.id)
          .eq('status', 'active')
          .gt('next_payment_date', new Date().toISOString().split('T')[0])
          .limit(1);

        if (activeSub && activeSub.length > 0) {
          await supabase
            .from('users')
            .update({ subscription_end_date: activeSub[0].next_payment_date.split('T')[0] })
            .eq('id', userProfile.id);
          userProfile.subscription_end_date = activeSub[0].next_payment_date.split('T')[0];
        } else {
          await supabase
            .from('users')
            .update({ plan_status: 'expired' })
            .eq('id', userProfile.id);
          userProfile.plan_status = 'expired';
        }
      }
    }

    const refreshedUser: StoredUser = {
      ...currentUser,
      ...userProfile,
      sessionId: currentUser.sessionId,
      lastActivity: currentUser.lastActivity,
    };

    storeUser(refreshedUser);
    return refreshedUser;
  } catch {
    return getStoredUser();
  }
}

// Refresh user's image limit from database
export async function refreshUserImageLimit(): Promise<number> {
  try {
    const currentUser = getStoredUser();
    if (!currentUser || !currentUser.id) {
      console.warn('⚠️ No authenticated user to refresh image limit');
      return 10;
    }

    const { data: userData, error } = await supabase
      .from('users')
      .select('max_images_per_product')
      .eq('id', currentUser.id)
      .maybeSingle();

    if (error) {
      console.error('❌ Error fetching image limit:', error);
      return currentUser.max_images_per_product || 10;
    }

    const limit = userData?.max_images_per_product || 10;

    // Update stored user with new limit
    updateStoredUser({ max_images_per_product: limit });

    devLog('✅ Image limit refreshed:', limit);
    return limit;
  } catch (error) {
    console.error('❌ Error refreshing image limit:', error);
    const currentUser = getStoredUser();
    return currentUser?.max_images_per_product || 10;
  }
}