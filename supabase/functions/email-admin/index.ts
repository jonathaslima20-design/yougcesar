import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// Painel do admin → E-mail (Resend). Lê/salva email_provider_config (tabela
// sem acesso direto pelo navegador) e manda e-mail de teste. A chave de API
// nunca volta inteira: só os últimos caracteres.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function maskKey(key: string): string {
  if (!key) return "";
  return "re_••••" + key.slice(-6);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface ResendDomain {
  name: string;
  status: string;
}

// Status do domínio do remetente no Resend ("verified", "pending", ...).
// null quando não deu para consultar (chave sem permissão de leitura etc.).
async function domainStatus(apiKey: string, fromEmail: string): Promise<{ domain: string; status: string } | null> {
  const domain = fromEmail.split("@")[1]?.toLowerCase();
  if (!apiKey || !domain) return null;
  try {
    const response = await fetch("https://api.resend.com/domains", {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { data?: ResendDomain[] };
    const match = (body.data || []).find((d) => d.name.toLowerCase() === domain);
    return { domain, status: match ? match.status : "not_found" };
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Não autorizado" }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const userClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return json({ error: "Não autorizado" }, 401);

    const admin = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: profile } = await admin.from("users").select("role, email").eq("id", user.id).maybeSingle();
    if (!profile || profile.role !== "admin") return json({ error: "Acesso negado" }, 403);

    const { action, payload } = await req.json();

    const { data: config } = await admin.from("email_provider_config").select("*").eq("id", 1).maybeSingle();
    if (!config) return json({ error: "Tabela email_provider_config sem a linha padrão. Rode a migração." }, 500);

    switch (action) {
      case "getConfig": {
        return json({
          config: {
            enabled: config.enabled,
            api_key_masked: maskKey(config.api_key),
            has_api_key: !!config.api_key,
            from_email: config.from_email,
            from_name: config.from_name,
            reply_to: config.reply_to,
            last_test_at: config.last_test_at,
            last_test_ok: config.last_test_ok,
            last_test_error: config.last_test_error,
            last_sent_at: config.last_sent_at,
            last_send_error: config.last_send_error,
            last_send_error_at: config.last_send_error_at,
            updated_at: config.updated_at,
          },
          domain: await domainStatus(config.api_key, config.from_email),
          hook_url: `${supabaseUrl}/functions/v1/send-auth-email`,
          hook_secret_configured: !!Deno.env.get("SEND_EMAIL_HOOK_SECRET"),
          admin_email: profile.email || user.email,
        });
      }

      case "saveConfig": {
        const p = (payload || {}) as {
          enabled?: boolean;
          api_key?: string;
          from_email?: string;
          from_name?: string;
          reply_to?: string;
        };
        const fromEmail = (p.from_email || "").trim().toLowerCase();
        const fromName = (p.from_name || "").trim();
        const replyTo = (p.reply_to || "").trim().toLowerCase();
        const newKey = (p.api_key || "").trim();

        if (fromEmail && !EMAIL_RE.test(fromEmail)) return json({ error: "E-mail do remetente inválido" }, 400);
        if (replyTo && !EMAIL_RE.test(replyTo)) return json({ error: "E-mail de resposta inválido" }, 400);
        if (newKey && !newKey.startsWith("re_")) return json({ error: 'A chave do Resend começa com "re_"' }, 400);

        const apiKey = newKey || config.api_key;
        if (p.enabled && (!apiKey || !fromEmail)) {
          return json({ error: "Para ativar, informe a chave de API e o e-mail do remetente" }, 400);
        }

        const { error } = await admin
          .from("email_provider_config")
          .update({
            enabled: !!p.enabled,
            api_key: apiKey,
            from_email: fromEmail,
            from_name: fromName || "VitrineTurbo",
            reply_to: replyTo || null,
            updated_by: user.id,
            updated_at: new Date().toISOString(),
          })
          .eq("id", 1);
        if (error) return json({ error: error.message }, 500);
        return json({ ok: true });
      }

      case "sendTest": {
        const to = String(payload?.to || profile.email || user.email || "").trim();
        if (!EMAIL_RE.test(to)) return json({ error: "Informe um e-mail válido para o teste" }, 400);
        if (!config.api_key || !config.from_email) {
          return json({ error: "Salve a chave de API e o remetente antes de testar" }, 400);
        }

        const response = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${config.api_key}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from: `${(config.from_name || "VitrineTurbo").replace(/["<>]/g, "")} <${config.from_email}>`,
            to: [to],
            subject: "Teste de envio · VitrineTurbo",
            html: `<p>Este é um e-mail de teste do painel do VitrineTurbo.</p><p>Se chegou, o Resend está configurado corretamente. Código de exemplo: <b>123456</b></p>`,
            text: "Este é um e-mail de teste do painel do VitrineTurbo. Se chegou, o Resend está configurado corretamente.",
            ...(config.reply_to ? { reply_to: config.reply_to } : {}),
          }),
        });

        const ok = response.ok;
        const detail = ok ? null : `Resend ${response.status}: ${(await response.text().catch(() => "")).slice(0, 300)}`;
        await admin
          .from("email_provider_config")
          .update({ last_test_at: new Date().toISOString(), last_test_ok: ok, last_test_error: detail })
          .eq("id", 1);

        if (!ok) return json({ error: detail }, 400);
        return json({ ok: true, to });
      }

      default:
        return json({ error: "Ação inválida" }, 400);
    }
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Erro inesperado" }, 500);
  }
});
