import {
  type Admin,
  type Merchant,
  type Settings,
  type Step,
  formatDateOnly,
  formatDateSp,
  functionUrl,
  unsubscribeToken,
} from "./shared.ts";

// ---------------------------------------------------------------- variáveis

export const VARIABLES: { key: string; label: string }[] = [
  { key: "nome", label: "Primeiro nome do lojista" },
  { key: "loja", label: "Nome da loja" },
  { key: "link_loja", label: "Endereço da vitrine" },
  { key: "progresso", label: "Passos do onboarding feitos, em %" },
  { key: "data_vencimento", label: "Data de vencimento da assinatura" },
  { key: "dias_restantes", label: "Dias até o vencimento" },
  { key: "oferta_desconto", label: "Valor do desconto da oferta (ex.: 20% ou R$ 10,00)" },
  { key: "oferta_validade", label: "Até quando a oferta vale" },
];

const ONBOARDING_TOTAL = 10;

export function usesOffer(step: Pick<Step, "subject" | "preheader" | "heading" | "body">): boolean {
  return /\{\{\s*oferta_/.test(`${step.subject} ${step.preheader} ${step.heading} ${step.body}`);
}

function firstName(merchant: Merchant): string {
  const raw = (merchant.owner_name || merchant.name || "").trim().split(/\s+/)[0] || "";
  if (!raw) return "";
  return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
}

export function baseVariables(merchant: Merchant, settings: Settings): Record<string, string> {
  const appUrl = settings.app_url.replace(/\/+$/, "");
  const steps = merchant.onboarding_completed_steps || [];
  const vars: Record<string, string> = {
    nome: firstName(merchant) || "lojista",
    loja: (merchant.name || "").trim() || "sua loja",
    link_loja: merchant.slug ? `${appUrl}/${merchant.slug}` : appUrl,
    progresso: String(Math.min(100, Math.round((steps.length / ONBOARDING_TOTAL) * 100))),
    data_vencimento: "",
    dias_restantes: "",
    oferta_desconto: "",
    oferta_validade: "",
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
  return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_match, key: string) => vars[key] ?? "");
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
  | { ok: true; offerId: string; discountLabel: string; validUntil: Date | null }
  | { ok: false; reason: string };

function money(value: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
}

async function discountLabel(admin: Admin, offer: OfferRow): Promise<string | null> {
  if (offer.cupom_id) {
    const { data: coupon } = await admin
      .from("coupons")
      .select("discount_type, discount_value, is_active")
      .eq("id", offer.cupom_id)
      .maybeSingle();
    if (coupon?.is_active && Number(coupon.discount_value) > 0) {
      const percent = coupon.discount_type === "percentage" || coupon.discount_type === "percent";
      return percent ? `${Number(coupon.discount_value)}%` : money(Number(coupon.discount_value));
    }
  }
  if (Number(offer.desconto_percentual) > 0) return `${Number(offer.desconto_percentual)}%`;
  if (Number(offer.desconto_valor_fixo) > 0) return money(Number(offer.desconto_valor_fixo));
  return null;
}

// Confere se a oferta do passo vale para este lojista e, quando `assign` é
// true, atribui a oferta a ele (offer_user_assignments) com validade. É essa
// atribuição que faz o desconto valer no checkout: os validadores do frontend
// e da função mercadopago aceitam oferta atribuída e recusam 'expirada'.
export async function resolveOffer(
  admin: Admin,
  step: Step,
  merchant: Merchant,
  options: { assign: boolean; automationKey: string },
): Promise<OfferResolution> {
  if (!step.offer_id) return { ok: false, reason: "sem_oferta" };
  // Indicados já têm o desconto de indicação; as ofertas não acumulam.
  if (merchant.referred_by) return { ok: false, reason: "indicado" };

  const { data: offer } = await admin
    .from("promotional_offers")
    .select("id, titulo, is_active, data_inicio, data_fim, desconto_percentual, desconto_valor_fixo, cupom_id, contador_modo, contador_horas_apos_cadastro")
    .eq("id", step.offer_id)
    .maybeSingle();
  const row = offer as OfferRow | null;
  const now = new Date();
  if (!row || !row.is_active) return { ok: false, reason: "oferta_inativa" };
  if (row.data_inicio && new Date(row.data_inicio) > now) return { ok: false, reason: "oferta_nao_comecou" };
  if (row.data_fim && new Date(row.data_fim) < now) return { ok: false, reason: "oferta_encerrada" };

  const label = await discountLabel(admin, row);
  if (!label) return { ok: false, reason: "oferta_sem_desconto" };

  // Desconto de Boas-vindas: não precisa de atribuição, vale pela janela pessoal.
  if (row.contador_modo === "apos_cadastro") {
    if (!row.contador_horas_apos_cadastro) return { ok: false, reason: "oferta_sem_prazo" };
    const start = new Date(merchant.storefront_ready_at || merchant.created_at).getTime();
    const deadline = new Date(start + row.contador_horas_apos_cadastro * 3_600_000);
    if (deadline <= now) return { ok: false, reason: "oferta_expirada" };
    return { ok: true, offerId: row.id, discountLabel: label, validUntil: deadline };
  }

  let validUntil = new Date(now.getTime() + step.offer_valid_hours * 3_600_000);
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
    // Um passo anterior (ou o admin) já deu esta oferta: o prazo é o dela.
    const current = existing.expires_at ? new Date(existing.expires_at as string) : null;
    if (current && current <= now) return { ok: false, reason: "oferta_expirada" };
    return { ok: true, offerId: row.id, discountLabel: label, validUntil: current ?? (row.data_fim ? new Date(row.data_fim) : null) };
  }
  if (existing && existing.status === "expirada") return { ok: false, reason: "oferta_ja_usada_ou_expirada" };

  if (options.assign) {
    const { error } = await admin.from("offer_user_assignments").insert({
      offer_id: row.id,
      user_id: merchant.id,
      status: "pendente",
      notes: `email:${options.automationKey}`,
      expires_at: validUntil.toISOString(),
    });
    if (error) return { ok: false, reason: `erro_atribuir_oferta: ${error.message}` };
  }
  return { ok: true, offerId: row.id, discountLabel: label, validUntil };
}

// ---------------------------------------------------------------- links

export function buttonUrl(
  step: Step,
  merchant: Merchant,
  settings: Settings,
  offerId: string | null,
): string | null {
  const appUrl = settings.app_url.replace(/\/+$/, "");
  let url: URL;
  switch (step.button_target) {
    case "painel":
      url = new URL(`${appUrl}/dashboard`);
      break;
    case "planos":
      url = new URL(`${appUrl}/dashboard`);
      url.searchParams.set("assinar", "1");
      if (offerId) url.searchParams.set("oferta", offerId);
      break;
    case "assinatura":
      url = new URL(`${appUrl}/dashboard/account`);
      break;
    case "loja":
      url = new URL(merchant.slug ? `${appUrl}/${merchant.slug}` : appUrl);
      break;
    default:
      return null;
  }
  url.searchParams.set("utm_source", "email");
  url.searchParams.set("utm_medium", "automacao");
  url.searchParams.set("utm_campaign", step.automation_key);
  url.searchParams.set("utm_content", `passo${step.position}`);
  return url.toString();
}

// ---------------------------------------------------------------- HTML

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function linkify(escaped: string): string {
  return escaped.replace(
    /(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g,
    '<a href="$1" style="color:#2563eb;text-decoration:underline">$1</a>',
  );
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
  unsubscribeUrl: string | null;
  oneClickUrl: string | null;
}

export async function renderStep(
  step: Step,
  vars: Record<string, string>,
  settings: Settings,
  options: { category: "marketing" | "transactional"; email: string; buttonHref: string | null },
): Promise<RenderedEmail> {
  const subject = fillVariables(step.subject, vars).replace(/\s+/g, " ").trim();
  const preheader = fillVariables(step.preheader, vars).trim();
  const heading = fillVariables(step.heading, vars).trim();
  const body = fillVariables(step.body, vars).trim();
  const buttonLabel = fillVariables(step.button_label, vars).trim();

  let unsubscribeUrl: string | null = null;
  let oneClickUrl: string | null = null;
  if (options.category === "marketing") {
    const token = await unsubscribeToken(settings.unsubscribe_secret, options.email);
    unsubscribeUrl = `${settings.app_url.replace(/\/+$/, "")}/descadastro?t=${encodeURIComponent(token)}`;
    oneClickUrl = `${functionUrl("unsubscribe")}?t=${encodeURIComponent(token)}`;
  }

  const paragraphs = body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map(
      (p) =>
        `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#44403c">${linkify(escapeHtml(p)).replace(/\n/g, "<br>")}</p>`,
    )
    .join("");

  const button =
    options.buttonHref && buttonLabel
      ? `<p style="margin:8px 0 4px"><a href="${escapeHtml(options.buttonHref)}" style="display:inline-block;background:#1c1917;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 24px;border-radius:10px">${escapeHtml(buttonLabel)}</a></p>`
      : "";

  const footerNote =
    options.category === "marketing"
      ? `Você recebe este e-mail porque tem uma conta no VitrineTurbo.${unsubscribeUrl ? ` <a href="${escapeHtml(unsubscribeUrl)}" style="color:#a8a29e;text-decoration:underline">Não quero mais receber estes e-mails</a>.` : ""}`
      : "Este é um aviso sobre a sua conta no VitrineTurbo.";

  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;background:#f5f5f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1c1917">
<span style="display:none!important;visibility:hidden;opacity:0;color:transparent;height:0;width:0;overflow:hidden">${escapeHtml(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;padding:32px 28px">
<tr><td>
<p style="margin:0 0 24px;font-size:15px;font-weight:700;color:#1c1917">VitrineTurbo</p>
${heading ? `<h1 style="margin:0 0 20px;font-size:22px;line-height:1.3;color:#1c1917">${escapeHtml(heading)}</h1>` : ""}
${paragraphs}
${button}
</td></tr></table>
<p style="max-width:560px;margin:16px auto 0;font-size:12px;line-height:1.5;color:#a8a29e;text-align:center">${footerNote}<br>${escapeHtml(settings.footer_text)}</p>
</td></tr></table></body></html>`;

  const textParts = [heading, body];
  if (options.buttonHref && buttonLabel) textParts.push(`${buttonLabel}: ${options.buttonHref}`);
  textParts.push(
    options.category === "marketing" && unsubscribeUrl
      ? `Para não receber mais estes e-mails: ${unsubscribeUrl}`
      : "Este é um aviso sobre a sua conta no VitrineTurbo.",
  );
  textParts.push(settings.footer_text);

  return { subject, html, text: textParts.filter(Boolean).join("\n\n"), unsubscribeUrl, oneClickUrl };
}

export function describeOfferDeadline(validUntil: Date | null): string {
  return validUntil ? formatDateSp(validUntil, true).replace(",", " às") : "tempo limitado";
}
