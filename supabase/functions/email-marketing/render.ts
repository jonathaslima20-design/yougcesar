import {
  type Admin,
  type ButtonTarget,
  type Content,
  type Language,
  type Merchant,
  type Settings,
  formatDateOnly,
  formatDateSp,
  functionUrl,
  spParts,
  unsubscribeToken,
} from "./shared.ts";
import {
  type Block,
  type OfferView,
  type SummaryData,
  DICTIONARY,
  blocksToHtml,
  blocksToText,
  escapeHtml,
} from "./blocks.ts";

// ---------------------------------------------------------------- variáveis

export const VARIABLES: { key: string; label: string }[] = [
  { key: "nome", label: "Primeiro nome do lojista" },
  { key: "loja", label: "Nome da loja" },
  { key: "link_loja", label: "Endereço da vitrine" },
  { key: "link_painel", label: "Link para o painel do lojista" },
  { key: "progresso", label: "Passos do onboarding feitos, em %" },
  { key: "data_vencimento", label: "Data de vencimento da assinatura" },
  { key: "dias_restantes", label: "Dias até o vencimento" },
  { key: "oferta_desconto", label: "Valor do desconto da oferta (ex.: 20% ou R$ 10,00)" },
  { key: "oferta_validade", label: "Até quando a oferta vale" },
  { key: "cupom", label: "Código do cupom da oferta (se a oferta tiver cupom)" },
  { key: "validade_cupom", label: "Até quando o cupom vale" },
  { key: "mes", label: "Mês do resumo (ex.: novembro)" },
  { key: "visitas_mes", label: "Visitas da loja no mês (resumo mensal)" },
  { key: "visitantes_mes", label: "Visitantes da loja no mês" },
  { key: "cliques_whatsapp_mes", label: "Cliques no WhatsApp no mês" },
  { key: "pedidos_mes", label: "Pedidos no mês" },
];

// Texto reserva quando o dado está vazio. Também dá para escrever {{nome|amigo}}.
const DEFAULT_FALLBACK: Record<string, string> = {
  nome: "lojista",
  loja: "sua loja",
};

const ONBOARDING_TOTAL = 11;

function firstName(merchant: Merchant): string {
  const raw = (merchant.owner_name || merchant.name || "").trim().split(/\s+/)[0] || "";
  if (!raw) return "";
  return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
}

export function baseVariables(merchant: Merchant, settings: Settings): Record<string, string> {
  const appUrl = settings.app_url.replace(/\/+$/, "");
  const steps = merchant.onboarding_completed_steps || [];
  const vars: Record<string, string> = {
    nome: firstName(merchant),
    loja: (merchant.name || "").trim(),
    link_loja: merchant.slug ? `${appUrl}/${merchant.slug}` : appUrl,
    link_painel: `${appUrl}/dashboard`,
    progresso: String(Math.min(100, Math.round((steps.length / ONBOARDING_TOTAL) * 100))),
    data_vencimento: "",
    dias_restantes: "",
    oferta_desconto: "",
    oferta_validade: "",
    cupom: "",
    validade_cupom: "",
    mes: "",
    visitas_mes: "",
    visitantes_mes: "",
    cliques_whatsapp_mes: "",
    pedidos_mes: "",
  };
  if (merchant.subscription_end_date) {
    vars.data_vencimento = formatDateOnly(merchant.subscription_end_date);
    const [y, m, d] = merchant.subscription_end_date.split("-").map(Number);
    const days = Math.ceil((Date.UTC(y, m - 1, d, 15) - Date.now()) / 86_400_000);
    vars.dias_restantes = String(Math.max(0, days));
  }
  return vars;
}

export function fillVariables(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{\s*([a-z_]+)\s*(?:\|([^}]*))?\}\}/g, (_m, key: string, fallback?: string) => {
    const value = vars[key];
    if (value) return value;
    if (fallback !== undefined) return fallback.trim();
    return DEFAULT_FALLBACK[key] ?? "";
  });
}

// ---------------------------------------------------------------- ofertas

interface OfferRow {
  id: string;
  titulo: string | null;
  is_active: boolean;
  data_inicio: string | null;
  data_fim: string | null;
  desconto_percentual: number | null;
  desconto_valor_fixo: number | null;
  cupom_id: string | null;
  contador_modo: string | null;
  contador_horas_apos_cadastro: number | null;
}

export type OfferResolution =
  | { ok: true; offerId: string; discountLabel: string; code: string | null; validUntil: Date | null }
  | { ok: false; reason: string };

function money(value: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
}

async function discountInfo(admin: Admin, offer: OfferRow): Promise<{ label: string; code: string | null } | null> {
  if (offer.cupom_id) {
    const { data: coupon } = await admin
      .from("coupons")
      .select("code, discount_type, discount_value, is_active")
      .eq("id", offer.cupom_id)
      .maybeSingle();
    if (coupon?.is_active && Number(coupon.discount_value) > 0) {
      const percent = coupon.discount_type === "percentage" || coupon.discount_type === "percent";
      return {
        label: percent ? `${Number(coupon.discount_value)}%` : money(Number(coupon.discount_value)),
        code: (coupon.code as string) || null,
      };
    }
  }
  if (Number(offer.desconto_percentual) > 0) return { label: `${Number(offer.desconto_percentual)}%`, code: null };
  if (Number(offer.desconto_valor_fixo) > 0) return { label: money(Number(offer.desconto_valor_fixo)), code: null };
  return null;
}

// Confere se a oferta vale para este lojista e, quando `assign` é true,
// atribui a oferta a ele (offer_user_assignments) com validade. É essa
// atribuição que faz o desconto valer no checkout: os validadores do frontend
// e da função mercadopago aceitam oferta atribuída e recusam 'expirada'.
export async function resolveOffer(
  admin: Admin,
  source: { offer_id: string | null; offer_valid_hours: number },
  merchant: Merchant,
  options: { assign: boolean; sourceKey: string },
): Promise<OfferResolution> {
  if (!source.offer_id) return { ok: false, reason: "sem_oferta" };
  // Indicados já têm o desconto de indicação; as ofertas não acumulam.
  if (merchant.referred_by) return { ok: false, reason: "indicado" };

  const { data: offer } = await admin
    .from("promotional_offers")
    .select("id, titulo, is_active, data_inicio, data_fim, desconto_percentual, desconto_valor_fixo, cupom_id, contador_modo, contador_horas_apos_cadastro")
    .eq("id", source.offer_id)
    .maybeSingle();
  const row = offer as OfferRow | null;
  const now = new Date();
  if (!row || !row.is_active) return { ok: false, reason: "oferta_inativa" };
  if (row.data_inicio && new Date(row.data_inicio) > now) return { ok: false, reason: "oferta_nao_comecou" };
  if (row.data_fim && new Date(row.data_fim) < now) return { ok: false, reason: "oferta_encerrada" };

  const info = await discountInfo(admin, row);
  if (!info) return { ok: false, reason: "oferta_sem_desconto" };

  // Desconto de Boas-vindas: não precisa de atribuição, vale pela janela pessoal.
  if (row.contador_modo === "apos_cadastro") {
    if (!row.contador_horas_apos_cadastro) return { ok: false, reason: "oferta_sem_prazo" };
    const start = new Date(merchant.storefront_ready_at || merchant.created_at).getTime();
    const deadline = new Date(start + row.contador_horas_apos_cadastro * 3_600_000);
    if (deadline <= now) return { ok: false, reason: "oferta_expirada" };
    return { ok: true, offerId: row.id, discountLabel: info.label, code: info.code, validUntil: deadline };
  }

  let validUntil = new Date(now.getTime() + source.offer_valid_hours * 3_600_000);
  if (row.data_fim && new Date(row.data_fim) < validUntil) validUntil = new Date(row.data_fim);

  const { data: existing } = await admin
    .from("offer_user_assignments")
    .select("id, status, expires_at")
    .eq("offer_id", row.id)
    .eq("user_id", merchant.id)
    .order("assigned_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existing && existing.status !== "expirada") {
    // Um e-mail anterior (ou o admin) já deu esta oferta: o prazo é o dela.
    const current = existing.expires_at ? new Date(existing.expires_at as string) : null;
    if (current && current <= now) return { ok: false, reason: "oferta_expirada" };
    return {
      ok: true,
      offerId: row.id,
      discountLabel: info.label,
      code: info.code,
      validUntil: current ?? (row.data_fim ? new Date(row.data_fim) : null),
    };
  }
  if (existing && existing.status === "expirada") return { ok: false, reason: "oferta_ja_usada_ou_expirada" };

  if (options.assign) {
    const { error } = await admin.from("offer_user_assignments").insert({
      offer_id: row.id,
      user_id: merchant.id,
      status: "pendente",
      notes: `email:${options.sourceKey}`.slice(0, 200),
      expires_at: validUntil.toISOString(),
    });
    if (error) return { ok: false, reason: `erro_atribuir_oferta: ${error.message}` };
  }
  return { ok: true, offerId: row.id, discountLabel: info.label, code: info.code, validUntil };
}

export function describeOfferDeadline(validUntil: Date | null): string {
  return validUntil ? formatDateSp(validUntil, true).replace(",", " às") : "tempo limitado";
}

export function applyOfferVariables(vars: Record<string, string>, offer: OfferView) {
  vars.oferta_desconto = offer.label;
  vars.oferta_validade = offer.validity;
  vars.cupom = offer.code || "";
  vars.validade_cupom = offer.validity;
}

// ---------------------------------------------------------------- resumo do mês

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

// Mês anterior ao de `now` (fuso de São Paulo).
export function previousMonthRange(now = new Date()): { from: Date; to: Date; label: string; key: string } {
  const { year, month } = spParts(now);
  const prevMonth = month === 1 ? 12 : month - 1;
  const prevYear = month === 1 ? year - 1 : year;
  return {
    from: new Date(Date.UTC(prevYear, prevMonth - 1, 1, 3)),
    to: new Date(Date.UTC(year, month - 1, 1, 3)),
    label: MONTHS[prevMonth - 1],
    key: `${prevYear}-${String(prevMonth).padStart(2, "0")}`,
  };
}

export async function loadMonthSummary(admin: Admin, userId: string, now = new Date()) {
  const range = previousMonthRange(now);
  const { data, error } = await admin.rpc("email_store_month_summary", {
    p_user: userId,
    p_from: range.from.toISOString(),
    p_to: range.to.toISOString(),
  });
  if (error || !data) return null;
  const raw = data as Record<string, unknown>;
  const summary: SummaryData = {
    views: Number(raw.views) || 0,
    visitors: Number(raw.visitors) || 0,
    whatsapp_clicks: Number(raw.whatsapp_clicks) || 0,
    orders: Number(raw.orders) || 0,
    sales: Number(raw.sales) || 0,
    revenue: Number(raw.revenue) || 0,
    top_products: Array.isArray(raw.top_products) ? (raw.top_products as SummaryData["top_products"]) : [],
  };
  return { summary, monthLabel: range.label };
}

export function applySummaryVariables(vars: Record<string, string>, summary: SummaryData, monthLabel: string) {
  vars.mes = monthLabel;
  vars.visitas_mes = String(summary.views);
  vars.visitantes_mes = String(summary.visitors);
  vars.cliques_whatsapp_mes = String(summary.whatsapp_clicks);
  vars.pedidos_mes = String(summary.orders);
}

// ---------------------------------------------------------------- links

export interface Utm {
  campaign: string;
  content: string;
}

export function linkFor(
  target: ButtonTarget,
  url: string | undefined,
  merchant: Merchant,
  settings: Settings,
  offerId: string | null,
  utm: Utm,
): string | null {
  const appUrl = settings.app_url.replace(/\/+$/, "");
  let link: URL;
  switch (target) {
    case "painel":
      link = new URL(`${appUrl}/dashboard`);
      break;
    case "planos":
      link = new URL(`${appUrl}/dashboard`);
      link.searchParams.set("assinar", "1");
      if (offerId) link.searchParams.set("oferta", offerId);
      break;
    case "assinatura":
      link = new URL(`${appUrl}/dashboard/account`);
      break;
    case "loja":
      link = new URL(merchant.slug ? `${appUrl}/${merchant.slug}` : appUrl);
      break;
    case "url":
      if (!url) return null;
      try {
        link = new URL(url);
      } catch {
        return null;
      }
      // Só marca UTM nos links do próprio VitrineTurbo.
      if (!link.href.startsWith(appUrl)) return link.toString();
      break;
    default:
      return null;
  }
  link.searchParams.set("utm_source", "email");
  link.searchParams.set("utm_medium", "email");
  link.searchParams.set("utm_campaign", utm.campaign);
  link.searchParams.set("utm_content", utm.content);
  return link.toString();
}

// ---------------------------------------------------------------- e-mail completo

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
  unsubscribeUrl: string | null;
  oneClickUrl: string | null;
}

export interface RenderInput {
  content: Content;
  vars: Record<string, string>;
  settings: Settings;
  category: "marketing" | "transactional";
  email: string;
  language: Language;
  merchant: Merchant;
  offer: OfferView | null;
  offerId: string | null;
  summary: SummaryData | null;
  utm: Utm;
}

export async function renderEmail(input: RenderInput): Promise<RenderedEmail> {
  const { content, vars, settings } = input;
  const t = DICTIONARY[input.language];
  const fill = (text: string) => fillVariables(text, vars);
  const subject = fill(content.subject).replace(/\s+/g, " ").trim();
  const preheader = fill(content.preheader).trim();
  const ctx = {
    fill,
    href: (b: Extract<Block, { type: "button" }>) =>
      linkFor(b.target, b.url, input.merchant, settings, input.offerId, input.utm),
    offer: input.offer,
    summary: input.summary,
    t,
  };
  const blocks = content.blocks as Block[];

  let unsubscribeUrl: string | null = null;
  let oneClickUrl: string | null = null;
  if (input.category === "marketing") {
    const token = await unsubscribeToken(settings.unsubscribe_secret, input.email);
    unsubscribeUrl = `${settings.app_url.replace(/\/+$/, "")}/descadastro?t=${encodeURIComponent(token)}`;
    oneClickUrl = `${functionUrl("unsubscribe")}?t=${encodeURIComponent(token)}`;
  }

  const footerNote = input.category === "marketing"
    ? `${escapeHtml(t.marketingFooter)}${unsubscribeUrl ? ` <a href="${escapeHtml(unsubscribeUrl)}" style="color:#a8a29e;text-decoration:underline">${escapeHtml(t.unsubscribe)}</a>.` : ""}`
    : escapeHtml(t.transactionalFooter);

  const lang = input.language === "pt" ? "pt-BR" : input.language;
  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;background:#f5f5f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1c1917">
<span style="display:none!important;visibility:hidden;opacity:0;color:transparent;height:0;width:0;overflow:hidden;mso-hide:all">${escapeHtml(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f4"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px">
<tr><td style="padding:32px 28px">
<p style="margin:0 0 24px;font-size:15px;font-weight:700;color:#1c1917">VitrineTurbo</p>
${blocksToHtml(blocks, ctx)}
</td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px"><tr><td style="padding:16px 8px 0;font-size:12px;line-height:1.5;color:#a8a29e;text-align:center">${footerNote}<br>${escapeHtml(settings.footer_text)}</td></tr></table>
</td></tr></table></body></html>`;

  const textParts = [blocksToText(blocks, ctx)];
  textParts.push(
    input.category === "marketing" && unsubscribeUrl ? `${t.textUnsubscribe} ${unsubscribeUrl}` : t.transactionalFooter,
  );
  textParts.push(settings.footer_text);

  return { subject, html, text: textParts.filter(Boolean).join("\n\n"), unsubscribeUrl, oneClickUrl };
}
