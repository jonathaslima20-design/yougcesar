import { supabaseBuyer } from '../supabaseBuyer';

export interface Customer {
  id: string;
  email: string;
  full_name: string;
  whatsapp: string | null;
  country_code: string;
  cpf: string | null;
  avatar_url?: string | null;
  created_at?: string;
  updated_at?: string;
}

const STORAGE_KEYS = {
  CUSTOMER: 'vitrineturbo_buyer_user',
} as const;

function storeCustomer(customer: Customer): void {
  localStorage.setItem(STORAGE_KEYS.CUSTOMER, JSON.stringify(customer));
}

export function getStoredCustomer(): Customer | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEYS.CUSTOMER);
    return stored ? (JSON.parse(stored) as Customer) : null;
  } catch {
    return null;
  }
}

function clearStoredCustomer(): void {
  localStorage.removeItem(STORAGE_KEYS.CUSTOMER);
}

export async function registerBuyer(
  email: string,
  password: string,
  data: { full_name: string; whatsapp?: string; country_code?: string }
): Promise<{ customer: Customer | null; error: string | null; alreadyExists?: boolean }> {
  const normalizedEmail = email.trim().toLowerCase();

  const { data: authData, error: authError } = await supabaseBuyer.auth.signUp({
    email: normalizedEmail,
    password,
  });

  if (authError) {
    if (
      authError.code === 'user_already_exists' ||
      authError.message?.includes('already registered') ||
      authError.message?.includes('already in use')
    ) {
      return { customer: null, error: 'Já existe uma conta com este e-mail. Entre para continuar.', alreadyExists: true };
    }
    return { customer: null, error: authError.message || 'Erro ao criar conta' };
  }

  if (!authData.user) {
    return { customer: null, error: 'Erro ao criar conta' };
  }

  const { data: customer, error: profileError } = await supabaseBuyer
    .from('customers')
    .upsert({
      id: authData.user.id,
      email: normalizedEmail,
      full_name: data.full_name,
      whatsapp: data.whatsapp || null,
      country_code: data.country_code || '55',
    })
    .select()
    .single();

  if (profileError || !customer) {
    return { customer: null, error: profileError?.message || 'Erro ao criar perfil de comprador' };
  }

  storeCustomer(customer);
  return { customer, error: null };
}

export async function authenticateBuyer(
  email: string,
  password: string
): Promise<{ customer: Customer | null; error: string | null }> {
  const normalizedEmail = email.trim().toLowerCase();

  const { data: authData, error: authError } = await supabaseBuyer.auth.signInWithPassword({
    email: normalizedEmail,
    password,
  });

  if (authError) {
    if (authError.message?.includes('Invalid login credentials')) {
      return { customer: null, error: 'E-mail ou senha incorretos' };
    }
    return { customer: null, error: authError.message || 'Erro ao entrar' };
  }

  if (!authData.user) {
    return { customer: null, error: 'Erro ao entrar' };
  }

  const { data: customer, error: profileError } = await supabaseBuyer
    .from('customers')
    .select('*')
    .eq('id', authData.user.id)
    .maybeSingle();

  if (profileError || !customer) {
    return { customer: null, error: 'Perfil de comprador não encontrado para esta conta' };
  }

  storeCustomer(customer);
  return { customer, error: null };
}

export async function updateBuyerProfile(
  customerId: string,
  data: { full_name: string; whatsapp?: string | null; country_code?: string; cpf?: string | null }
): Promise<{ customer: Customer | null; error: string | null }> {
  const { data: customer, error } = await supabaseBuyer
    .from('customers')
    .update({
      full_name: data.full_name,
      whatsapp: data.whatsapp || null,
      country_code: data.country_code || '55',
      ...(data.cpf !== undefined ? { cpf: data.cpf } : {}),
    })
    .eq('id', customerId)
    .select()
    .single();

  if (error || !customer) {
    return { customer: null, error: error?.message || 'Erro ao atualizar perfil' };
  }

  storeCustomer(customer);
  return { customer, error: null };
}

// Lighter-weight than updateBuyerProfile: the checkout page only has the
// CPF on hand (not the buyer's full profile), and saving it there is a
// best-effort convenience so the next purchase can skip asking again.
export async function updateBuyerCpf(customerId: string, cpf: string): Promise<Customer | null> {
  const { data: customer, error } = await supabaseBuyer
    .from('customers')
    .update({ cpf })
    .eq('id', customerId)
    .select()
    .single();

  if (error || !customer) return null;
  storeCustomer(customer);
  return customer;
}

function randomPassword(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// Compra sem senha: cria a conta do comprador por trás, com uma senha
// aleatória que ninguém conhece. A sessão fica neste navegador; para voltar em
// outro aparelho o comprador entra com código por e-mail (ou define uma senha
// em "Esqueci minha senha"). alreadyExists avisa que o e-mail já tem conta e
// o comprador precisa provar que é dele (código ou senha).
export async function quickRegisterBuyer(data: {
  email: string;
  full_name: string;
  whatsapp?: string;
  country_code?: string;
}): Promise<{ customer: Customer | null; error: string | null; alreadyExists?: boolean }> {
  return registerBuyer(data.email, randomPassword(), {
    full_name: data.full_name,
    whatsapp: data.whatsapp,
    country_code: data.country_code,
  });
}

// Envia o código de 6 dígitos para um e-mail que já tem conta. Nunca cria
// conta nova por aqui (shouldCreateUser: false): conta nova nasce no checkout
// ou no cadastro, com nome e WhatsApp.
export async function sendBuyerEmailCode(email: string, storeSlug?: string): Promise<{ error: string | null }> {
  const { error } = await supabaseBuyer.auth.signInWithOtp({
    email: email.trim().toLowerCase(),
    // emailRedirectTo leva o slug da loja: o hook send-auth-email usa para pôr
    // o nome e o logo da loja no e-mail.
    options: {
      shouldCreateUser: false,
      ...(storeSlug ? { emailRedirectTo: `${window.location.origin}/${storeSlug}` } : {}),
    },
  });
  if (error) {
    if (error.code === 'otp_disabled' || /signups not allowed|user not found/i.test(error.message || '')) {
      return { error: 'Não encontramos uma conta com este e-mail.' };
    }
    if (error.status === 429 || /rate limit|security purposes/i.test(error.message || '')) {
      return { error: 'Aguarde um minuto antes de pedir outro código.' };
    }
    return { error: error.message || 'Não foi possível enviar o código' };
  }
  return { error: null };
}

// Confere o código e abre a sessão. Se a conta existe no login mas ainda não
// tem perfil de comprador (ex.: e-mail de um lojista), o perfil é criado aqui.
export async function verifyBuyerEmailCode(
  email: string,
  token: string
): Promise<{ customer: Customer | null; error: string | null }> {
  const normalizedEmail = email.trim().toLowerCase();
  const { data, error } = await supabaseBuyer.auth.verifyOtp({
    email: normalizedEmail,
    token: token.replace(/\D/g, ''),
    type: 'email',
  });

  if (error || !data.user) {
    if (/expired|invalid/i.test(error?.message || '')) {
      return { customer: null, error: 'Código inválido ou expirado. Confira ou peça um novo.' };
    }
    return { customer: null, error: error?.message || 'Não foi possível confirmar o código' };
  }

  const { data: existing } = await supabaseBuyer
    .from('customers')
    .select('*')
    .eq('id', data.user.id)
    .maybeSingle();

  if (existing) {
    storeCustomer(existing);
    return { customer: existing, error: null };
  }

  const { data: created, error: createError } = await supabaseBuyer
    .from('customers')
    .upsert({ id: data.user.id, email: normalizedEmail, full_name: normalizedEmail.split('@')[0] })
    .select()
    .single();

  if (createError || !created) {
    return { customer: null, error: createError?.message || 'Erro ao criar perfil de comprador' };
  }
  storeCustomer(created);
  return { customer: created, error: null };
}

// Define (ou troca) a senha do comprador logado — usado depois do código em
// "Esqueci minha senha".
export async function setBuyerPassword(password: string): Promise<{ error: string | null }> {
  const { error } = await supabaseBuyer.auth.updateUser({ password });
  if (error) {
    if (error.code === 'same_password') return { error: null };
    if (error.code === 'weak_password') return { error: 'Escolha uma senha mais forte (mínimo 6 caracteres).' };
    return { error: error.message || 'Não foi possível salvar a nova senha' };
  }
  return { error: null };
}

export async function logoutBuyer(): Promise<void> {
  try {
    await supabaseBuyer.auth.signOut();
  } finally {
    clearStoredCustomer();
  }
}

// Start Google OAuth for the buyer client (separate from the merchant's
// signInWithGoogle in simpleAuth.ts, which redirects to /auth/callback and
// resolves against the `users` table instead of `customers`).
export async function signInWithGoogleBuyer(options?: {
  redirectTo?: string;
  storeSlug?: string;
}): Promise<{ error: string | null }> {
  try {
    const params = new URLSearchParams();
    if (options?.storeSlug) params.set('loja', options.storeSlug);
    if (options?.redirectTo) params.set('from', options.redirectTo);
    const query = params.toString();

    const { error } = await supabaseBuyer.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/conta/auth/callback${query ? `?${query}` : ''}`,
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

// Completes the buyer's Google OAuth round-trip. `supabaseBuyer` has
// `detectSessionInUrl: false` (see supabaseBuyer.ts) so nothing auto-parses
// the `?code=` param on the callback route — this exchanges it explicitly.
// The `code` no longer lives in `window.location` by the time this runs:
// earlyBuyerOAuthCapture.ts (imported first in main.tsx, before any Supabase
// client exists) already stripped it and stashed the original URL, so the
// merchant `supabase` client's own auto-detection doesn't race for it.
export async function resolveBuyerOAuthCallback(): Promise<{ customer: Customer | null; error: string | null }> {
  const stashedUrl = sessionStorage.getItem('vitrineturbo_buyer_oauth_url');
  sessionStorage.removeItem('vitrineturbo_buyer_oauth_url');

  const callbackUrl = stashedUrl || window.location.href;
  const parsedParams = new URL(callbackUrl).searchParams;
  const oauthError = parsedParams.get('error_description') || parsedParams.get('error');
  if (oauthError) {
    return { customer: null, error: oauthError };
  }

  const { data, error: exchangeError } = await supabaseBuyer.auth.exchangeCodeForSession(callbackUrl);

  if (exchangeError || !data.session?.user) {
    // Supabase throws this when the PKCE code_verifier in localStorage doesn't
    // match the code being exchanged — almost always because Google bounced the
    // flow out to the system browser from an in-app webview (WhatsApp, Instagram),
    // which doesn't share localStorage with the webview that started the flow.
    const isFlowStateError = /flow state|code verifier/i.test(exchangeError?.message || '');
    const error = isFlowStateError
      ? 'Não foi possível concluir o login com Google neste navegador. Se você abriu o link pelo WhatsApp, Instagram ou outro aplicativo, toque no menu (⋮) e escolha "Abrir no navegador", depois tente novamente.'
      : exchangeError?.message || 'Não foi possível concluir o login com Google';
    return { customer: null, error };
  }

  const authUser = data.session.user;
  const normalizedEmail = (authUser.email || '').trim().toLowerCase();
  const fullName =
    (authUser.user_metadata?.full_name as string | undefined) ||
    (authUser.user_metadata?.name as string | undefined) ||
    normalizedEmail;

  const { data: customer, error: upsertError } = await supabaseBuyer
    .from('customers')
    .upsert({
      id: authUser.id,
      email: normalizedEmail,
      full_name: fullName,
    })
    .select()
    .single();

  if (upsertError || !customer) {
    return { customer: null, error: upsertError?.message || 'Erro ao criar perfil de comprador' };
  }

  storeCustomer(customer);
  return { customer, error: null };
}

// Resolves whatever Supabase Auth session currently exists on the buyer
// client into a Customer profile. Supabase itself persists/refreshes the
// underlying token across reloads; this just re-syncs the local `customers`
// profile cache and lets the caller know if there's an active buyer session.
export async function resolveBuyerSession(): Promise<{ customer: Customer | null; error: string | null }> {
  const {
    data: { session },
  } = await supabaseBuyer.auth.getSession();

  if (!session?.user) {
    clearStoredCustomer();
    return { customer: null, error: null };
  }

  const { data: customer, error } = await supabaseBuyer
    .from('customers')
    .select('*')
    .eq('id', session.user.id)
    .maybeSingle();

  if (error || !customer) {
    clearStoredCustomer();
    return { customer: null, error: error?.message || null };
  }

  storeCustomer(customer);
  return { customer, error: null };
}
