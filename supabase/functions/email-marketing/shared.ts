import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

export type Admin = SupabaseClient;

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function adminClient(): Admin {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
}

export const TIME_ZONE = "America/Sao_Paulo";
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface Settings {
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
  app_url: string;
  footer_text: string;
  webhook_secret: string;
  unsubscribe_secret: string;
  monthly_limit: number;
  last_run_at: string | null;
  last_run_summary: Record<string, unknown> | null;
  last_run_error: string | null;
}

export type Topic = "novidades" | "dicas" | "ofertas";
export type Language = "pt" | "es" | "en";
export type ButtonTarget = "nenhum" | "painel" | "planos" | "assinatura" | "loja" | "url";

export interface Automation {
  key: string;
  name: string;
  description: string;
  category: "marketing" | "transactional";
  enabled: boolean;
  enabled_at: string | null;
  position: number;
  topic: Topic | null;
  control_percent: number;
  max_lateness_hours: number | null;
  group_label: string | null;
}

// Conteúdo de um e-mail: assunto, pré-texto e blocos (ver blocks.ts).
export interface Content {
  subject: string;
  preheader: string;
  blocks: unknown[];
}

export type Translations = Partial<Record<"es" | "en", Content>>;

export interface Step {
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
  blocks: unknown[] | null;
  ab_enabled: boolean;
  variant_b: Partial<Content> | null;
  ab_winner: "a" | "b" | null;
  translations: Translations;
}

export interface Merchant {
  id: string;
  email: string;
  name: string | null;
  owner_name: string | null;
  slug: string | null;
  role: string | null;
  plan_status: string | null;
  is_blocked: boolean | null;
  created_at: string;
  storefront_ready_at: string | null;
  subscription_end_date: string | null;
  payment_failed_at: string | null;
  referred_by: string | null;
  managed_by_partner_id: string | null;
  onboarding_completed_steps: string[] | null;
  billing_provider: string | null;
  language: string | null;
  last_login_at: string | null;
}

export const MERCHANT_COLUMNS =
  "id, email, name, owner_name, slug, role, plan_status, is_blocked, created_at, storefront_ready_at, subscription_end_date, payment_failed_at, referred_by, managed_by_partner_id, onboarding_completed_steps, billing_provider, language, last_login_at";

export function languageOf(merchant: Pick<Merchant, "language"> | null | undefined): Language {
  const lang = (merchant?.language || "").toLowerCase();
  if (lang.startsWith("es")) return "es";
  if (lang.startsWith("en")) return "en";
  return "pt";
}

// Número estável entre 0 e 1 a partir de um texto (sorteio do A/B e do grupo de controle).
export function hashToUnit(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

export async function loadMerchants(admin: Admin, ids: string[]): Promise<Map<string, Merchant>> {
  const map = new Map<string, Merchant>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await admin.from("users").select(MERCHANT_COLUMNS).in("id", ids.slice(i, i + 200));
    for (const m of (data || []) as Merchant[]) map.set(m.id, m);
  }
  return map;
}

export async function loadSettings(admin: Admin): Promise<Settings> {
  const { data, error } = await admin.from("email_marketing_settings").select("*").eq("id", 1).maybeSingle();
  if (error || !data) throw new Error("email_marketing_settings sem a linha padrão. Rode a migração.");
  return data as Settings;
}

export async function loadResendKey(admin: Admin): Promise<string | null> {
  const { data } = await admin.from("email_provider_config").select("api_key").eq("id", 1).maybeSingle();
  return (data?.api_key as string) || null;
}

// ---------------------------------------------------------------- tempo (SP)

export function spParts(date: Date): { year: number; month: number; day: number; hour: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour") };
}

// Meia-noite de hoje em São Paulo, como instante UTC (SP não tem horário de verão desde 2019: UTC-3).
export function spStartOfToday(now = new Date()): Date {
  const { year, month, day } = spParts(now);
  return new Date(Date.UTC(year, month - 1, day, 3, 0, 0));
}

export function formatDateSp(value: string | Date, withTime = false): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  }).format(date);
}

// "2026-12-20" (date de vencimento) → meio-dia de SP desse dia.
export function endDateAnchor(dateOnly: string): Date {
  const [y, m, d] = dateOnly.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 15, 0, 0));
}

export function formatDateOnly(dateOnly: string): string {
  const [y, m, d] = dateOnly.split("-");
  return `${d}/${m}/${y}`;
}

// ---------------------------------------------------------------- descadastro

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64url(value: string): string {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  return new TextDecoder().decode(Uint8Array.from(atob(padded), (c) => c.charCodeAt(0)));
}

async function hmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return base64url(new Uint8Array(signature)).slice(0, 32);
}

export async function unsubscribeToken(secret: string, email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  return `${base64url(new TextEncoder().encode(normalized))}.${await hmac(secret, normalized)}`;
}

export async function readUnsubscribeToken(secret: string, token: string): Promise<string | null> {
  const [encoded, signature] = token.split(".");
  if (!encoded || !signature) return null;
  let email: string;
  try {
    email = fromBase64url(encoded);
  } catch {
    return null;
  }
  if (!EMAIL_RE.test(email)) return null;
  const expected = await hmac(secret, email);
  if (expected.length !== signature.length) return null;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0 ? email : null;
}

export function functionUrl(path: string): string {
  return `${Deno.env.get("SUPABASE_URL")}/functions/v1/email-marketing/${path}`;
}

// ---------------------------------------------------------------- Resend

export interface OutgoingEmail {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string | null;
  headers?: Record<string, string>;
  tags?: { name: string; value: string }[];
  idempotencyKey?: string;
}

export async function sendViaResend(
  apiKey: string,
  email: OutgoingEmail,
): Promise<{ id: string | null; error: string | null }> {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      ...(email.idempotencyKey ? { "Idempotency-Key": email.idempotencyKey } : {}),
    },
    body: JSON.stringify({
      from: email.from,
      to: [email.to],
      subject: email.subject,
      html: email.html,
      text: email.text,
      ...(email.replyTo ? { reply_to: email.replyTo } : {}),
      ...(email.headers ? { headers: email.headers } : {}),
      ...(email.tags ? { tags: email.tags } : {}),
    }),
  });
  if (response.ok) {
    const body = (await response.json().catch(() => ({}))) as { id?: string };
    return { id: body.id || null, error: null };
  }
  const detail = await response.text().catch(() => "");
  return { id: null, error: `Resend ${response.status}: ${detail.slice(0, 300)}` };
}

export function fromHeader(name: string, email: string): string {
  const safeName = name.replace(/["<>\r\n]/g, "").trim().slice(0, 60) || "VitrineTurbo";
  return `${safeName} <${email}>`;
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
