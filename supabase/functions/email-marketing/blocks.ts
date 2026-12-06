import type { ButtonTarget, Content, Language, Step } from "./shared.ts";

// Editor por blocos: o admin empilha blocos e o sistema gera o HTML (tabelas e
// estilos inline, que funcionam no Gmail, no Outlook e no celular) e a versão
// só texto. O rodapé legal com descadastro é fixo e fica fora dos blocos.

export type Block =
  | { type: "heading"; text: string }
  | { type: "text"; text: string }
  | { type: "image"; url: string; alt?: string; href?: string }
  | { type: "button"; label: string; target: ButtonTarget; url?: string }
  | { type: "coupon"; title?: string }
  | { type: "testimonial"; quote: string; author?: string }
  | { type: "stores"; title?: string; items: { name: string; url: string; image_url?: string }[] }
  | { type: "summary" }
  | { type: "divider" };

const BUTTON_TARGETS: ButtonTarget[] = ["nenhum", "painel", "planos", "assinatura", "loja", "url"];
const HTTPS_RE = /^https:\/\/[^\s"'<>]+$/i;

function str(value: unknown, max: number): string {
  return String(value ?? "").slice(0, max);
}

// Valida o que vem do painel. Devolve a lista limpa ou uma mensagem de erro.
export function sanitizeBlocks(input: unknown): Block[] | string {
  if (!Array.isArray(input)) return "Conteúdo inválido";
  if (input.length > 40) return "Use no máximo 40 blocos";
  const out: Block[] = [];
  for (const raw of input) {
    const b = (raw || {}) as Record<string, unknown>;
    switch (b.type) {
      case "heading":
      case "text": {
        const text = str(b.text, b.type === "heading" ? 300 : 6000);
        out.push({ type: b.type, text });
        break;
      }
      case "image": {
        const url = str(b.url, 1000).trim();
        if (!HTTPS_RE.test(url)) return "A imagem precisa de um endereço que comece com https://";
        const href = str(b.href, 1000).trim();
        if (href && !HTTPS_RE.test(href)) return "O link da imagem precisa começar com https://";
        out.push({ type: "image", url, alt: str(b.alt, 200), ...(href ? { href } : {}) });
        break;
      }
      case "button": {
        const target = String(b.target || "painel") as ButtonTarget;
        if (!BUTTON_TARGETS.includes(target) || target === "nenhum") return "Destino do botão inválido";
        const url = str(b.url, 1000).trim();
        if (target === "url" && !HTTPS_RE.test(url)) return "O botão com link próprio precisa de um endereço https://";
        const label = str(b.label, 60).trim();
        if (!label) return "O botão precisa de um texto";
        out.push({ type: "button", label, target, ...(target === "url" ? { url } : {}) });
        break;
      }
      case "coupon":
        out.push({ type: "coupon", title: str(b.title, 120) });
        break;
      case "testimonial":
        out.push({ type: "testimonial", quote: str(b.quote, 1500), author: str(b.author, 200) });
        break;
      case "stores": {
        const items = Array.isArray(b.items) ? b.items.slice(0, 6) : [];
        const clean = [];
        for (const it of items as Record<string, unknown>[]) {
          const url = str(it?.url, 1000).trim();
          const name = str(it?.name, 80).trim();
          if (!name || !HTTPS_RE.test(url)) return "Cada loja de exemplo precisa de nome e de um link https://";
          const image = str(it?.image_url, 1000).trim();
          if (image && !HTTPS_RE.test(image)) return "A imagem da loja precisa começar com https://";
          clean.push({ name, url, ...(image ? { image_url: image } : {}) });
        }
        out.push({ type: "stores", title: str(b.title, 120), items: clean });
        break;
      }
      case "summary":
      case "divider":
        out.push({ type: b.type });
        break;
      default:
        return "Tipo de bloco desconhecido";
    }
  }
  return out;
}

// Passos antigos (título + texto + botão) viram blocos.
export function legacyBlocks(step: Pick<Step, "heading" | "body" | "button_label" | "button_target">): Block[] {
  const blocks: Block[] = [];
  if (step.heading.trim()) blocks.push({ type: "heading", text: step.heading });
  if (step.body.trim()) blocks.push({ type: "text", text: step.body });
  if (step.button_target !== "nenhum" && step.button_target !== "url" && step.button_label.trim()) {
    blocks.push({ type: "button", label: step.button_label, target: step.button_target });
  }
  return blocks;
}

export function stepContent(step: Step): Content {
  return {
    subject: step.subject,
    preheader: step.preheader,
    blocks: Array.isArray(step.blocks) ? step.blocks : legacyBlocks(step),
  };
}

const OFFER_VAR_RE = /\{\{\s*(oferta_|cupom|validade_cupom)/;
const SUMMARY_VAR_RE = /\{\{\s*(visitas_mes|visitantes_mes|cliques_whatsapp_mes|pedidos_mes|vendas_mes)/;

export function contentUsesOffer(content: Content): boolean {
  const blocks = content.blocks as Block[];
  return OFFER_VAR_RE.test(`${content.subject} ${content.preheader} ${JSON.stringify(blocks)}`) ||
    blocks.some((b) => b?.type === "coupon");
}

export function contentUsesSummary(content: Content): boolean {
  const blocks = content.blocks as Block[];
  return SUMMARY_VAR_RE.test(`${content.subject} ${content.preheader} ${JSON.stringify(blocks)}`) ||
    blocks.some((b) => b?.type === "summary");
}

// ---------------------------------------------------------------- HTML

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function richText(value: string): string {
  return escapeHtml(value)
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(
      /(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g,
      '<a href="$1" style="color:#2563eb;text-decoration:underline">$1</a>',
    )
    .replace(/\n/g, "<br>");
}

export interface SummaryData {
  views: number;
  visitors: number;
  whatsapp_clicks: number;
  orders: number;
  sales: number;
  revenue: number;
  top_products: { title: string; views: number }[];
}

export interface OfferView {
  label: string;
  code: string | null;
  validity: string;
}

export interface BlockContext {
  fill: (text: string) => string;
  href: (block: Extract<Block, { type: "button" }>) => string | null;
  offer: OfferView | null;
  summary: SummaryData | null;
  t: Dictionary;
}

export interface Dictionary {
  discount: string;
  coupon: string;
  validUntil: string;
  views: string;
  visitors: string;
  whatsapp: string;
  orders: string;
  mostViewed: string;
  marketingFooter: string;
  unsubscribe: string;
  transactionalFooter: string;
  textUnsubscribe: string;
}

export const DICTIONARY: Record<Language, Dictionary> = {
  pt: {
    discount: "de desconto",
    coupon: "Cupom",
    validUntil: "Válido até",
    views: "Visitas",
    visitors: "Visitantes",
    whatsapp: "Cliques no WhatsApp",
    orders: "Pedidos",
    mostViewed: "Produtos mais vistos",
    marketingFooter: "Você recebe este e-mail porque tem uma conta no VitrineTurbo.",
    unsubscribe: "Não quero mais receber estes e-mails",
    transactionalFooter: "Este é um aviso sobre a sua conta no VitrineTurbo.",
    textUnsubscribe: "Para não receber mais estes e-mails:",
  },
  es: {
    discount: "de descuento",
    coupon: "Cupón",
    validUntil: "Válido hasta",
    views: "Visitas",
    visitors: "Visitantes",
    whatsapp: "Clics en WhatsApp",
    orders: "Pedidos",
    mostViewed: "Productos más vistos",
    marketingFooter: "Recibes este correo porque tienes una cuenta en VitrineTurbo.",
    unsubscribe: "No quiero recibir más estos correos",
    transactionalFooter: "Este es un aviso sobre tu cuenta en VitrineTurbo.",
    textUnsubscribe: "Para no recibir más estos correos:",
  },
  en: {
    discount: "off",
    coupon: "Coupon",
    validUntil: "Valid until",
    views: "Views",
    visitors: "Visitors",
    whatsapp: "WhatsApp clicks",
    orders: "Orders",
    mostViewed: "Most viewed products",
    marketingFooter: "You get this email because you have a VitrineTurbo account.",
    unsubscribe: "Stop receiving these emails",
    transactionalFooter: "This is a notice about your VitrineTurbo account.",
    textUnsubscribe: "To stop receiving these emails:",
  },
};

const P = 'style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#44403c"';

function blockHtml(block: Block, ctx: BlockContext): string {
  switch (block.type) {
    case "heading": {
      const text = ctx.fill(block.text).trim();
      return text ? `<h1 style="margin:0 0 20px;font-size:22px;line-height:1.3;color:#1c1917">${escapeHtml(text)}</h1>` : "";
    }
    case "text":
      return ctx.fill(block.text)
        .split(/\n\s*\n/)
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p) => `<p ${P}>${richText(p)}</p>`)
        .join("");
    case "image": {
      const img = `<img src="${escapeHtml(block.url)}" alt="${escapeHtml(ctx.fill(block.alt || ""))}" width="504" style="display:block;width:100%;max-width:504px;height:auto;border:0;border-radius:10px">`;
      return `<div style="margin:0 0 16px">${block.href ? `<a href="${escapeHtml(block.href)}">${img}</a>` : img}</div>`;
    }
    case "button": {
      const href = ctx.href(block);
      const label = ctx.fill(block.label).trim();
      if (!href || !label) return "";
      return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 20px"><tr><td style="border-radius:10px;background:#1c1917"><a href="${escapeHtml(href)}" style="display:inline-block;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 24px;border-radius:10px">${escapeHtml(label)}</a></td></tr></table>`;
    }
    case "coupon": {
      if (!ctx.offer) return "";
      const title = ctx.fill(block.title || "").trim();
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px"><tr><td style="border:2px dashed #16a34a;border-radius:12px;padding:18px;text-align:center;background:#f0fdf4">
${title ? `<p style="margin:0 0 6px;font-size:13px;color:#166534;text-transform:uppercase;letter-spacing:.04em">${escapeHtml(title)}</p>` : ""}
<p style="margin:0;font-size:28px;font-weight:700;color:#14532d">${escapeHtml(ctx.offer.label)} ${escapeHtml(ctx.t.discount)}</p>
${ctx.offer.code ? `<p style="margin:8px 0 0;font-size:14px;color:#166534">${escapeHtml(ctx.t.coupon)}: <strong style="font-family:monospace;font-size:16px">${escapeHtml(ctx.offer.code)}</strong></p>` : ""}
<p style="margin:8px 0 0;font-size:13px;color:#166534">${escapeHtml(ctx.t.validUntil)} ${escapeHtml(ctx.offer.validity)}</p>
</td></tr></table>`;
    }
    case "testimonial": {
      const quote = ctx.fill(block.quote).trim();
      if (!quote) return "";
      const author = ctx.fill(block.author || "").trim();
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px"><tr><td style="border-left:4px solid #1c1917;background:#fafaf9;padding:14px 16px;border-radius:0 10px 10px 0">
<p style="margin:0;font-size:15px;line-height:1.6;color:#44403c;font-style:italic">“${richText(quote)}”</p>
${author ? `<p style="margin:8px 0 0;font-size:13px;color:#78716c">— ${escapeHtml(author)}</p>` : ""}
</td></tr></table>`;
    }
    case "stores": {
      if (!block.items.length) return "";
      const title = ctx.fill(block.title || "").trim();
      const cells = block.items.map((it) =>
        `<tr><td style="padding:8px 0;border-bottom:1px solid #f5f5f4">
${it.image_url ? `<img src="${escapeHtml(it.image_url)}" alt="" width="40" height="40" style="width:40px;height:40px;border-radius:8px;object-fit:cover;vertical-align:middle;margin-right:10px;border:0">` : ""}
<a href="${escapeHtml(it.url)}" style="font-size:15px;color:#1c1917;font-weight:600;text-decoration:none;vertical-align:middle">${escapeHtml(it.name)}</a></td></tr>`
      ).join("");
      return `${title ? `<p style="margin:0 0 8px;font-size:15px;font-weight:600;color:#1c1917">${escapeHtml(title)}</p>` : ""}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px">${cells}</table>`;
    }
    case "summary": {
      const s = ctx.summary;
      if (!s) return "";
      const stat = (value: number, label: string) =>
        `<td width="50%" style="padding:6px"><div style="background:#fafaf9;border-radius:10px;padding:14px;text-align:center"><p style="margin:0;font-size:24px;font-weight:700;color:#1c1917">${value.toLocaleString("pt-BR")}</p><p style="margin:4px 0 0;font-size:12px;color:#78716c">${escapeHtml(label)}</p></div></td>`;
      const top = s.top_products.length
        ? `<p style="margin:12px 0 6px;font-size:14px;font-weight:600;color:#1c1917">${escapeHtml(ctx.t.mostViewed)}</p>` +
          s.top_products.map((p, i) =>
            `<p style="margin:0 0 4px;font-size:14px;color:#44403c">${i + 1}. ${escapeHtml(p.title)} <span style="color:#a8a29e">· ${p.views}</span></p>`
          ).join("")
        : "";
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 8px"><tr>${stat(s.views, ctx.t.views)}${stat(s.visitors, ctx.t.visitors)}</tr><tr>${stat(s.whatsapp_clicks, ctx.t.whatsapp)}${stat(s.orders, ctx.t.orders)}</tr></table>${top}<div style="height:12px"></div>`;
    }
    case "divider":
      return `<hr style="border:0;border-top:1px solid #e7e5e4;margin:8px 0 20px">`;
  }
}

export function blocksToHtml(blocks: Block[], ctx: BlockContext): string {
  return blocks.map((b) => blockHtml(b, ctx)).join("\n");
}

export function blocksToText(blocks: Block[], ctx: BlockContext): string {
  const parts: string[] = [];
  for (const b of blocks) {
    switch (b.type) {
      case "heading":
      case "text": {
        const text = ctx.fill(b.text).replace(/\*\*/g, "").trim();
        if (text) parts.push(text);
        break;
      }
      case "image":
        if (b.href) parts.push(b.href);
        break;
      case "button": {
        const href = ctx.href(b);
        if (href) parts.push(`${ctx.fill(b.label)}: ${href}`);
        break;
      }
      case "coupon":
        if (ctx.offer) {
          parts.push(
            `${ctx.offer.label} ${ctx.t.discount}${ctx.offer.code ? ` · ${ctx.t.coupon}: ${ctx.offer.code}` : ""} · ${ctx.t.validUntil} ${ctx.offer.validity}`,
          );
        }
        break;
      case "testimonial":
        if (b.quote.trim()) parts.push(`"${ctx.fill(b.quote)}"${b.author ? ` — ${ctx.fill(b.author)}` : ""}`);
        break;
      case "stores":
        if (b.items.length) parts.push(b.items.map((it) => `${it.name}: ${it.url}`).join("\n"));
        break;
      case "summary":
        if (ctx.summary) {
          const s = ctx.summary;
          parts.push(
            `${ctx.t.views}: ${s.views}\n${ctx.t.visitors}: ${s.visitors}\n${ctx.t.whatsapp}: ${s.whatsapp_clicks}\n${ctx.t.orders}: ${s.orders}`,
          );
        }
        break;
      case "divider":
        parts.push("—");
        break;
    }
  }
  return parts.join("\n\n");
}
