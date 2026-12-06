import { supabase } from './supabase';

const ENDPOINT = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/email-admin`;

export interface EmailProviderConfig {
  enabled: boolean;
  api_key_masked: string;
  has_api_key: boolean;
  from_email: string;
  from_name: string;
  reply_to: string | null;
  last_test_at: string | null;
  last_test_ok: boolean | null;
  last_test_error: string | null;
  last_sent_at: string | null;
  last_send_error: string | null;
  last_send_error_at: string | null;
  updated_at: string;
}

export interface EmailAdminState {
  config: EmailProviderConfig;
  domain: { domain: string; status: string } | null;
  hook_url: string;
  hook_secret_configured: boolean;
  admin_email: string;
}

async function call<T>(action: string, payload?: unknown): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session?.access_token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ action, payload }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `Erro ${response.status}`);
  return body as T;
}

export const getEmailConfig = () => call<EmailAdminState>('getConfig');

export const saveEmailConfig = (payload: {
  enabled: boolean;
  api_key?: string;
  from_email: string;
  from_name: string;
  reply_to?: string;
}) => call<{ ok: true }>('saveConfig', payload);

export const sendTestEmail = (to: string) => call<{ ok: true; to: string }>('sendTest', { to });
