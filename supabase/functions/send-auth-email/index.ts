import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { Webhook } from "npm:standardwebhooks@1.0.0";

// Supabase "Send Email Hook": o Supabase Auth chama esta função em vez de usar
// o SMTP dele para cada e-mail de autenticação (código de 6 dígitos, etc.).
// O envio sai pelo Resend com a chave/remetente salvos em
// email_provider_config pelo painel do admin (/admin/email).
//
// Configuração única no painel do Supabase: Authentication → Hooks →
// Send Email Hook → HTTPS → URL desta função; o segredo gerado lá vai no
// secret SEND_EMAIL_HOOK_SECRET. Deploy com --no-verify-jwt (quem chama é o
// Supabase Auth, autenticado pela assinatura do webhook, não por JWT).

interface HookUser {
  email: string;
  new_email?: string;
}

interface HookEmailData {
  token: string;
  token_hash: string;
  redirect_to: string;
  email_action_type: string;
  site_url: string;
  token_new?: string;
  token_hash_new?: string;
}

interface StoreBrand {
  name: string;
  logoUrl: string | null;
}

function hookError(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: { http_code: status, message } }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// O app manda o comprador para /<slug-da-loja>/... como redirect_to quando
// pede o código; daí sai a marca da loja no e-mail. Sem loja: VitrineTurbo.
async function resolveStoreBrand(
  admin: ReturnType<typeof createClient>,
  redirectTo: string,
): Promise<StoreBrand | null> {
  try {
    const firstSegment = new URL(redirectTo).pathname.split("/").filter(Boolean)[0];
    if (!firstSegment || !/^[a-z0-9-]+$/i.test(firstSegment)) return null;
    const { data } = await admin
      .from("users")
      .select("name, avatar_url")
      .eq("slug", firstSegment)
      .maybeSingle();
    if (!data?.name) return null;
    return { name: data.name as string, logoUrl: (data.avatar_url as string) || null };
  } catch {
    return null;
  }
}

function subjectFor(action: string, brandName: string): string {
  switch (action) {
    case "recovery":
      return `Seu código para redefinir a senha · ${brandName}`;
    case "email_change":
      return `Confirme seu novo e-mail · ${brandName}`;
    case "reauthentication":
      return `Seu código de confirmação · ${brandName}`;
    default:
      return `Seu código de acesso · ${brandName}`;
  }
}

function introFor(action: string): string {
  switch (action) {
    case "recovery":
      return "Use o código abaixo para criar uma nova senha.";
    case "email_change":
      return "Use o código abaixo para confirmar a troca de e-mail.";
    case "reauthentication":
      return "Use o código abaixo para confirmar esta ação.";
    case "signup":
      return "Use o código abaixo para confirmar seu e-mail.";
    default:
      return "Use o código abaixo para entrar. Não precisa de senha.";
  }
}

// Link de confirmação do próprio Supabase (/auth/v1/verify). Só vai nos
// e-mails da plataforma (lojista): o painel do lojista espera clicar num link,
// por exemplo ao trocar o e-mail no Perfil. E-mails de loja (comprador) levam
// só o código, para não devolver ?code= na URL da loja.
function verifyLink(tokenHash: string, action: string, redirectTo: string): string | null {
  if (!tokenHash) return null;
  const base = Deno.env.get("SUPABASE_URL");
  if (!base) return null;
  const params = new URLSearchParams({ token: tokenHash, type: action });
  if (redirectTo) params.set("redirect_to", redirectTo);
  return `${base}/auth/v1/verify?${params.toString()}`;
}

function introLinkFor(action: string): string {
  switch (action) {
    case "recovery":
      return "Clique no botão abaixo para criar uma nova senha.";
    case "email_change":
      return "Clique no botão abaixo para confirmar a troca de e-mail.";
    case "signup":
      return "Clique no botão abaixo para confirmar seu e-mail.";
    case "invite":
      return "Você foi convidado. Clique no botão abaixo para aceitar.";
    default:
      return "Clique no botão abaixo para entrar.";
  }
}

function buttonLabelFor(action: string): string {
  switch (action) {
    case "recovery":
      return "Criar nova senha";
    case "email_change":
      return "Confirmar novo e-mail";
    case "signup":
      return "Confirmar e-mail";
    case "invite":
      return "Aceitar convite";
    default:
      return "Entrar";
  }
}

function renderEmail(
  brand: StoreBrand,
  action: string,
  code: string,
  link: string | null,
): { html: string; text: string } {
  const name = escapeHtml(brand.name);
  const logo = brand.logoUrl
    ? `<img src="${escapeHtml(brand.logoUrl)}" alt="${name}" width="48" height="48" style="border-radius:12px;display:block;margin:0 auto 12px;object-fit:cover" />`
    : "";
  const intro = link ? introLinkFor(action) : introFor(action);
  const button = link
    ? `<p style="margin:0 0 20px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#1c1917;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 24px;border-radius:10px">${escapeHtml(buttonLabelFor(action))}</a></p><p style="margin:0 0 8px;font-size:13px;color:#78716c">Ou use o código:</p>`
    : "";
  const html = `<!doctype html><html><body style="margin:0;background:#f5f5f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1c1917">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#ffffff;border-radius:16px;padding:32px 28px;text-align:center">
<tr><td>${logo}<p style="margin:0 0 20px;font-size:16px;font-weight:600">${name}</p>
<p style="margin:0 0 20px;font-size:15px;line-height:1.5;color:#44403c">${escapeHtml(intro)}</p>
${button}<p style="margin:0 0 20px;font-size:34px;letter-spacing:8px;font-weight:700;font-family:'SFMono-Regular',Menlo,Consolas,monospace">${escapeHtml(code)}</p>
<p style="margin:0;font-size:13px;line-height:1.5;color:#78716c">O código vale por alguns minutos. Se não foi você que pediu, pode ignorar este e-mail.</p>
</td></tr></table>
<p style="margin:16px 0 0;font-size:11px;color:#a8a29e">Enviado por VitrineTurbo</p>
</td></tr></table></body></html>`;
  const linkLine = link ? `${buttonLabelFor(action)}: ${link}\n\n` : "";
  const text = `${brand.name}\n\n${intro}\n\n${linkLine}Código: ${code}\n\nO código vale por alguns minutos. Se não foi você que pediu, ignore este e-mail.`;
  return { html, text };
}

async function sendViaResend(
  config: { api_key: string; from_email: string; from_name: string; reply_to: string | null },
  fromName: string,
  to: string,
  subject: string,
  body: { html: string; text: string },
): Promise<string | null> {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.api_key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: `${fromName} <${config.from_email}>`,
      to: [to],
      subject,
      html: body.html,
      text: body.text,
      ...(config.reply_to ? { reply_to: config.reply_to } : {}),
    }),
  });
  if (response.ok) return null;
  const detail = await response.text().catch(() => "");
  return `Resend ${response.status}: ${detail.slice(0, 300)}`;
}

// Nome do remetente: o da loja quando o e-mail é de uma loja, senão o
// configurado. Aspas e sinais <> quebrariam o cabeçalho From.
function safeFromName(value: string): string {
  return value.replace(/["<>\r\n]/g, "").trim().slice(0, 60) || "VitrineTurbo";
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return hookError(405, "Method not allowed");

  const hookSecret = Deno.env.get("SEND_EMAIL_HOOK_SECRET");
  if (!hookSecret) return hookError(500, "SEND_EMAIL_HOOK_SECRET não configurado");

  const payload = await req.text();
  let user: HookUser;
  let emailData: HookEmailData;
  try {
    const wh = new Webhook(hookSecret.replace("v1,whsec_", ""));
    const verified = wh.verify(payload, Object.fromEntries(req.headers)) as {
      user: HookUser;
      email_data: HookEmailData;
    };
    user = verified.user;
    emailData = verified.email_data;
  } catch {
    return hookError(401, "Assinatura do webhook inválida");
  }

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const { data: config } = await admin
    .from("email_provider_config")
    .select("enabled, api_key, from_email, from_name, reply_to")
    .eq("id", 1)
    .maybeSingle();

  if (!config?.enabled || !config.api_key || !config.from_email) {
    return hookError(500, "Envio de e-mail desativado no painel do admin");
  }

  const storeBrand = await resolveStoreBrand(admin, emailData.redirect_to || "");
  const brand: StoreBrand = storeBrand ?? { name: config.from_name || "VitrineTurbo", logoUrl: null };
  const fromName = safeFromName(storeBrand ? storeBrand.name : config.from_name);
  const action = emailData.email_action_type;

  // Troca de e-mail segura manda um código para cada endereço; nos demais
  // casos é um código só, para o e-mail da conta.
  // (Nomes invertidos de propósito pelo Supabase: token/token_hash vão para o
  // e-mail novo e token_new/token_hash_new para o atual.)
  const messages: { to: string; code: string; hash: string }[] = [];
  if (action === "email_change" && user.new_email) {
    if (emailData.token) messages.push({ to: user.new_email, code: emailData.token, hash: emailData.token_hash });
    if (emailData.token_new) {
      messages.push({ to: user.email, code: emailData.token_new, hash: emailData.token_hash_new || "" });
    }
  } else if (emailData.token) {
    messages.push({ to: user.email, code: emailData.token, hash: emailData.token_hash });
  }
  const redirectTo = emailData.redirect_to || emailData.site_url || "";

  if (messages.length === 0) return hookError(500, `Sem código para o tipo de e-mail "${action}"`);

  for (const message of messages) {
    const error = await sendViaResend(
      config,
      fromName,
      message.to,
      subjectFor(action, brand.name),
      renderEmail(brand, action, message.code, storeBrand ? null : verifyLink(message.hash, action, redirectTo)),
    );
    if (error) {
      console.error("send-auth-email:", error);
      await admin
        .from("email_provider_config")
        .update({ last_send_error: error, last_send_error_at: new Date().toISOString() })
        .eq("id", 1);
      return hookError(500, "Não foi possível enviar o e-mail agora");
    }
  }

  await admin.from("email_provider_config").update({ last_sent_at: new Date().toISOString() }).eq("id", 1);
  return new Response(JSON.stringify({}), { status: 200, headers: { "Content-Type": "application/json" } });
});
