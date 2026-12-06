/*
  # Provedor de e-mail transacional (Resend)

  Guarda a chave de API do Resend e o remetente usados pela edge function
  `send-auth-email`, registrada no Supabase como "Send Email Hook". Com o hook
  ligado, todo e-mail de autenticação (código de 6 dígitos do comprador,
  recuperação de senha etc.) sai pelo Resend em vez do SMTP padrão do
  Supabase, que só entrega para membros da equipe do projeto.

  O admin edita esta configuração pelo painel (/admin/email), através da edge
  function `email-admin`, que confere se quem chama é admin.

  Segurança
    - RLS ligado e NENHUMA policy: só o service role (edge functions) lê e
      escreve. A chave de API nunca chega inteira ao navegador.
    - Sem acesso para anon/authenticated.

  Singleton: só existe a linha id = 1.
*/

CREATE TABLE IF NOT EXISTS email_provider_config (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  provider text NOT NULL DEFAULT 'resend' CHECK (provider IN ('resend')),
  enabled boolean NOT NULL DEFAULT false,
  api_key text NOT NULL DEFAULT '',
  from_email text NOT NULL DEFAULT '',
  from_name text NOT NULL DEFAULT 'VitrineTurbo',
  reply_to text,
  last_test_at timestamptz,
  last_test_ok boolean,
  last_test_error text,
  last_sent_at timestamptz,
  last_send_error text,
  last_send_error_at timestamptz,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE email_provider_config ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON email_provider_config FROM anon, authenticated;

INSERT INTO email_provider_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
