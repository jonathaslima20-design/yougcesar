import { supabase } from './supabase';

const BASE = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/email-marketing`;

// ---------------------------------------------------------------- conteúdo

export type ButtonTarget = 'nenhum' | 'painel' | 'planos' | 'assinatura' | 'loja' | 'url';
export type Topic = 'novidades' | 'dicas' | 'ofertas';
export type Language = 'pt' | 'es' | 'en';

export type EmailBlock =
  | { type: 'heading'; text: string }
  | { type: 'text'; text: string }
  | { type: 'image'; url: string; alt?: string; href?: string }
  | { type: 'button'; label: string; target: Exclude<ButtonTarget, 'nenhum'>; url?: string }
  | { type: 'coupon'; title?: string }
  | { type: 'testimonial'; quote: string; author?: string }
  | { type: 'stores'; title?: string; items: { name: string; url: string; image_url?: string }[] }
  | { type: 'summary' }
  | { type: 'divider' };

export interface EmailContent {
  subject: string;
  preheader: string;
  blocks: EmailBlock[];
}

export type Translations = Partial<Record<'es' | 'en', EmailContent>>;

// ---------------------------------------------------------------- automações

export interface Funnel {
  sent: number;
  opened: number;
  clicked: number;
  skipped: number;
  bounced: number;
  paid: number;
  revenue_cents: number;
}

export interface EmailStep {
  id: string;
  automation_key: string;
  position: number;
  enabled: boolean;
  delay_hours: number;
  subject: string;
  preheader: string;
  blocks: EmailBlock[];
  offer_id: string | null;
  offer_valid_hours: number;
  ab_enabled: boolean;
  variant_b: Partial<EmailContent> | null;
  ab_winner: 'a' | 'b' | null;
  translations: Translations;
  stats: Funnel;
  stats_a: Funnel;
  stats_b: Funnel;
}

export interface AutomationStats {
  active: number;
  completed: number;
  exited: number;
  converted: number;
  control_total: number;
  control_converted: number;
  treated_total: number;
  treated_converted: number;
}

export interface EmailAutomation {
  key: string;
  name: string;
  description: string;
  category: 'marketing' | 'transactional';
  enabled: boolean;
  enabled_at: string | null;
  topic: Topic | null;
  control_percent: number;
  max_lateness_hours: number | null;
  group_label: string | null;
  stats: AutomationStats;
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
  monthly_limit: number;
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

export interface EmailTemplate extends EmailContent {
  id: string;
  name: string;
  description: string;
  category: 'marketing' | 'transactional';
  language: Language;
  version: number;
  updated_at: string;
}

export interface AudienceCondition {
  field: string;
  op: string;
  value?: unknown;
  value2?: unknown;
}

export interface AudienceRules {
  match: 'all' | 'any';
  conditions: AudienceCondition[];
}

export interface EmailSegment {
  id: string;
  name: string;
  description: string;
  rules: AudienceRules;
  updated_at?: string;
}

export interface EmailMeta {
  admin_email: string;
  variables: { key: string; label: string }[];
  offers: EmailOffer[];
  templates: EmailTemplate[];
  segments: EmailSegment[];
  campaigns: { id: string; name: string; status: string }[];
  automations: { key: string; name: string }[];
}

export interface AutomationsOverview {
  settings: EmailMarketingSettings;
  has_resend_key: boolean;
  sent_today: number;
  webhook_url: string;
  automations: EmailAutomation[];
}

// ---------------------------------------------------------------- campanhas

export type CampaignStatus = 'draft' | 'scheduled' | 'sending' | 'paused' | 'sent' | 'canceled';

export interface CampaignFunnel {
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
  bounced: number;
  complained: number;
  skipped: number;
  paid: number;
  revenue_cents: number;
}

export interface EmailCampaign extends EmailContent {
  id: string;
  name: string;
  status: CampaignStatus;
  topic: Topic;
  translations: Translations;
  ab_mode: 'none' | 'assunto' | 'conteudo';
  variant_b: Partial<EmailContent> | null;
  ab_test_percent: number;
  ab_wait_hours: number;
  ab_metric: 'clique' | 'abertura';
  ab_winner: 'a' | 'b' | null;
  ab_decided_at: string | null;
  segment_id: string | null;
  rules: AudienceRules;
  offer_id: string | null;
  offer_valid_hours: number;
  channels: ('email' | 'sino')[];
  bell_title: string | null;
  bell_message: string | null;
  scheduled_at: string | null;
  best_time: boolean;
  recipients_count: number;
  bell_count: number;
  started_at: string | null;
  finished_at: string | null;
  canceled_at: string | null;
  created_at: string;
  updated_at: string;
  stats: { all: CampaignFunnel; a: CampaignFunnel; b: CampaignFunnel; pending: number };
}

export type CampaignInput = Omit<
  EmailCampaign,
  'id' | 'status' | 'ab_winner' | 'ab_decided_at' | 'scheduled_at' | 'recipients_count' | 'bell_count' |
  'started_at' | 'finished_at' | 'canceled_at' | 'created_at' | 'updated_at' | 'stats'
> & { id?: string };

export interface AudienceCount {
  total: number;
  sendable: number;
  excluded: { descadastro: number; bloqueio: number; preferencia: number };
  sample: { id: string; name: string | null; email: string; plan_status: string | null }[];
}

// ---------------------------------------------------------------- visão geral

export interface DashboardData {
  settings: EmailMarketingSettings;
  has_resend_key: boolean;
  totals: CampaignFunnel & { unsubscribes: number };
  usage: { sent_today: number; daily_limit: number; sent_month: number; monthly_limit: number };
  sources: (CampaignFunnel & { kind: 'automacao' | 'campanha'; key: string; name: string })[];
  daily: { day: string; sent: number; clicked: number }[];
  upcoming: { id: string; name: string; status: CampaignStatus; scheduled_at: string | null; recipients_count: number; channels: string[] }[];
  automations_enabled: number;
  automations_total: number;
}

// ---------------------------------------------------------------- contatos

export interface MerchantResult {
  id: string;
  name: string | null;
  email: string;
  slug: string | null;
  plan_status: string | null;
  language?: string | null;
}

export interface HistoryMessage {
  id: string;
  email: string;
  subject: string;
  status: string;
  skip_reason: string | null;
  category: string;
  automation_key: string | null;
  campaign_id: string | null;
  variant: string | null;
  created_at: string;
  sent_at: string | null;
  delivered_at: string | null;
  opened_at: string | null;
  clicked_at: string | null;
  bounced_at: string | null;
  complained_at: string | null;
}

export interface ContactHistory {
  email: string;
  user: { id: string; name: string | null; email: string; plan_status: string | null; created_at: string; language: string | null; slug: string | null } | null;
  suppression: { email: string; reason: string; details: string | null; created_at: string } | null;
  preferences: { novidades: boolean; dicas: boolean; ofertas: boolean } | null;
  messages: HistoryMessage[];
  enrollments: {
    id: string;
    automation_key: string;
    cycle_key: string;
    status: string;
    exit_reason: string | null;
    enrolled_at: string;
    next_due_at: string | null;
    next_position: number;
    is_control: boolean;
  }[];
  names: { automations: Record<string, string>; campaigns: Record<string, string> };
}

export interface Suppression {
  email: string;
  reason: 'unsubscribe' | 'bounce' | 'complaint' | 'manual';
  user_id: string | null;
  details: string | null;
  created_at: string;
}

// ---------------------------------------------------------------- chamadas

export class EmailApiError extends Error {
  constructor(message: string, public status: number, public body: Record<string, unknown>) {
    super(message);
  }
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
  if (!response.ok) throw new EmailApiError(body.error || `Erro ${response.status}`, response.status, body);
  return body as T;
}

type Ok = { ok: true };

export const emailApi = {
  meta: () => call<EmailMeta>('meta'),
  dashboard: () => call<DashboardData>('dashboard'),
  runNow: () => call<{ ok: true; summary: Record<string, unknown> }>('runNow'),

  // configurações
  settings: () => call<{ settings: EmailMarketingSettings; has_resend_key: boolean; webhook_url: string }>('settings'),
  saveSettings: (
    payload: Omit<EmailMarketingSettings, 'webhook_secret_configured' | 'last_run_at' | 'last_run_summary' | 'last_run_error'> & {
      webhook_secret?: string;
    },
  ) => call<Ok>('saveSettings', payload),

  // automações
  automations: () => call<AutomationsOverview>('overview'),
  setAutomation: (payload: { key: string; enabled?: boolean; control_percent?: number; max_lateness_hours?: number | null }) =>
    call<Ok>('setAutomation', payload),
  saveStep: (step: Omit<EmailStep, 'stats' | 'stats_a' | 'stats_b'>) => call<Ok>('saveStep', step),

  // pré-visualização e teste (qualquer conteúdo)
  preview: (payload: PreviewPayload) =>
    call<{ subject: string; html: string; text: string; notes: string[]; merchant: { id: string; name: string | null; email: string; language: Language } }>(
      'preview',
      payload,
    ),
  sendTest: (payload: PreviewPayload & { to: string }) => call<{ ok: true; to: string }>('sendTest', payload),

  // templates
  templates: () => call<{ templates: EmailTemplate[] }>('listTemplates'),
  saveTemplate: (payload: Partial<EmailTemplate> & EmailContent & { name: string }) =>
    call<{ ok: true; id: string; version: number }>('saveTemplate', payload),
  templateVersions: (id: string) =>
    call<{ versions: { id: string; version: number; subject: string; preheader: string; blocks: EmailBlock[]; saved_at: string }[] }>(
      'templateVersions',
      { id },
    ),
  archiveTemplate: (id: string) => call<Ok>('archiveTemplate', { id }),

  // públicos
  segments: () => call<{ segments: EmailSegment[] }>('listSegments'),
  saveSegment: (payload: { id?: string; name: string; description: string; rules: AudienceRules }) =>
    call<{ ok: true; id: string }>('saveSegment', payload),
  deleteSegment: (id: string) => call<Ok>('deleteSegment', { id }),
  countAudience: (rules: AudienceRules, topic?: Topic | null) => call<AudienceCount>('countAudience', { rules, topic }),

  // campanhas
  campaigns: () => call<{ campaigns: EmailCampaign[] }>('listCampaigns'),
  saveCampaign: (payload: CampaignInput) => call<{ ok: true; id: string; unscheduled?: boolean }>('saveCampaign', payload),
  scheduleCampaign: (payload: { id: string; scheduled_at?: string | null; confirm_count?: number }) =>
    call<{ ok: true; scheduled_at: string; audience: AudienceCount }>('scheduleCampaign', payload),
  pauseCampaign: (id: string) => call<Ok>('pauseCampaign', { id }),
  resumeCampaign: (id: string) => call<Ok>('resumeCampaign', { id }),
  cancelCampaign: (id: string) => call<Ok>('cancelCampaign', { id }),
  duplicateCampaign: (id: string) => call<{ ok: true; id: string }>('duplicateCampaign', { id }),
  deleteCampaign: (id: string) => call<Ok>('deleteCampaign', { id }),
  chooseWinner: (id: string, winner: 'a' | 'b') => call<Ok>('chooseWinner', { id, winner }),

  // contatos
  searchMerchants: (q: string) => call<{ merchants: MerchantResult[] }>('searchMerchants', { q }),
  contactHistory: (payload: { email?: string; user_id?: string }) => call<ContactHistory>('contactHistory', payload),
  suppressions: (payload: { reason?: string; q?: string }) =>
    call<{ suppressions: Suppression[]; counts: Record<string, number> }>('listSuppressions', payload),
  addSuppression: (email: string, details?: string) => call<Ok>('addSuppression', { email, details }),
  removeSuppression: (email: string) => call<Ok>('removeSuppression', { email }),
};

export interface PreviewPayload {
  content: EmailContent;
  category: 'marketing' | 'transactional';
  offer_id?: string | null;
  offer_valid_hours?: number;
  user_id?: string | null;
  language?: Language;
}

// Página pública /descadastro (sem login).
export interface UnsubscribeState {
  ok?: boolean;
  email: string;
  subscribed: boolean;
  blocked: boolean;
  preferences: { novidades: boolean; dicas: boolean; ofertas: boolean } | null;
}

export async function callUnsubscribe(
  token: string,
  action: 'status' | 'unsubscribe' | 'resubscribe' | 'setPreferences',
  preferences?: { novidades: boolean; dicas: boolean; ofertas: boolean },
) {
  const response = await fetch(`${BASE}/unsubscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: import.meta.env.VITE_SUPABASE_ANON_KEY },
    body: JSON.stringify({ token, action, preferences }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `Erro ${response.status}`);
  return body as UnsubscribeState;
}
