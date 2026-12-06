import { supabase } from './supabase';

const BASE = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/email-marketing`;

export type ButtonTarget = 'nenhum' | 'painel' | 'planos' | 'assinatura' | 'loja';

export interface EmailStep {
  id: string;
  automation_key: string;
  position: number;
  enabled: boolean;
  delay_hours: number;
  subject: string;
  preheader: string;
  heading: string;
  body: string;
  button_label: string;
  button_target: ButtonTarget;
  offer_id: string | null;
  offer_valid_hours: number;
  stats: { sent: number; opened: number; clicked: number; skipped: number; bounced: number };
}

export interface EmailAutomation {
  key: string;
  name: string;
  description: string;
  category: 'marketing' | 'transactional';
  enabled: boolean;
  enabled_at: string | null;
  stats: { active: number; completed: number; exited: number; converted: number };
  steps: EmailStep[];
}

export interface EmailMarketingSettings {
  sending_enabled: boolean;
  marketing_from_email: string;
  marketing_from_name: string;
  transactional_from_email: string;
  transactional_from_name: string;
  reply_to: string | null;
  daily_limit: number;
  daily_marketing_per_user: number;
  weekly_marketing_per_user: number;
  window_start_hour: number;
  window_end_hour: number;
  footer_text: string;
  webhook_secret_configured: boolean;
  last_run_at: string | null;
  last_run_summary: Record<string, unknown> | null;
  last_run_error: string | null;
}

export interface EmailOffer {
  id: string;
  titulo: string | null;
  is_active: boolean;
  desconto_percentual: number | null;
  desconto_valor_fixo: number | null;
  cupom_id: string | null;
  contador_modo: string | null;
  contador_horas_apos_cadastro: number | null;
  data_fim: string | null;
}

export interface RecentEmail {
  id: string;
  email: string;
  subject: string;
  status: string;
  skip_reason: string | null;
  automation_key: string | null;
  category: string;
  created_at: string;
  sent_at: string | null;
  opened_at: string | null;
  clicked_at: string | null;
}

export interface EmailMarketingOverview {
  settings: EmailMarketingSettings;
  has_resend_key: boolean;
  sent_today: number;
  webhook_url: string;
  admin_email: string;
  variables: { key: string; label: string }[];
  automations: EmailAutomation[];
  recent: RecentEmail[];
  offers: EmailOffer[];
}

async function call<T>(action: string, payload?: unknown): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  const response = await fetch(`${BASE}/admin`, {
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

type StepInput = Omit<EmailStep, 'stats'>;

export const getEmailMarketingOverview = () => call<EmailMarketingOverview>('overview');

export const saveEmailMarketingSettings = (
  payload: Omit<EmailMarketingSettings, 'webhook_secret_configured' | 'last_run_at' | 'last_run_summary' | 'last_run_error'> & {
    webhook_secret?: string;
  },
) => call<{ ok: true }>('saveSettings', payload);

export const setEmailAutomationEnabled = (key: string, enabled: boolean) =>
  call<{ ok: true }>('setAutomation', { key, enabled });

export const saveEmailStep = (step: StepInput) => call<{ ok: true }>('saveStep', step);

export const previewEmailStep = (step: StepInput, category: 'marketing' | 'transactional') =>
  call<{ subject: string; html: string; notes: string[] }>('preview', { step, category });

export const sendEmailStepTest = (step: StepInput, category: 'marketing' | 'transactional', to: string) =>
  call<{ ok: true; to: string }>('sendTest', { step, category, to });

export const runEmailDispatchNow = () => call<{ ok: true; summary: Record<string, unknown> }>('runNow');

// Página pública /descadastro (sem login).
export async function callUnsubscribe(token: string, action: 'status' | 'unsubscribe' | 'resubscribe') {
  const response = await fetch(`${BASE}/unsubscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: import.meta.env.VITE_SUPABASE_ANON_KEY },
    body: JSON.stringify({ token, action }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `Erro ${response.status}`);
  return body as { ok?: boolean; email: string; subscribed: boolean };
}
