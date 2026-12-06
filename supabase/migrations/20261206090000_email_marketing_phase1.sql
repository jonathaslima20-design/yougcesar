/*
  # Central de E-mails — Fase 1

  Automações de e-mail para lojistas (boas-vindas, renovação, pagamento
  recusado), enviadas pelo Resend pela edge function `email-marketing`, que o
  pg_cron chama a cada 10 minutos.

  Tabelas (todas com RLS ligado e SEM policy: só o service role lê e escreve;
  o admin usa a edge function, que confere o papel):
    - email_marketing_settings: remetentes, limites, janela de horário, segredo
      do webhook do Resend e segredo dos links de descadastro (singleton id=1).
    - email_automations / email_automation_steps: cada automação e seus e-mails
      (textos editáveis no painel, espera em horas, oferta opcional).
    - email_automation_enrollments: quem está em qual automação e quando sai o
      próximo e-mail. cycle_key evita inscrever duas vezes no mesmo ciclo (ex.:
      a mesma data de vencimento).
    - email_messages: um registro por e-mail (enviado, pulado, aberto, clicado).
      unique(enrollment_id, step_id) impede mandar o mesmo passo duas vezes.
    - email_events: eventos crus do webhook do Resend.
    - email_suppressions: descadastro (bloqueia só marketing), devolução e
      reclamação de spam (bloqueiam tudo).

  offer_user_assignments ganha expires_at: a oferta que um e-mail atribui vale
  por um tempo definido no painel; o disparador marca 'expirada' quando passa,
  e os dois validadores de oferta (frontend e função mercadopago) já recusam
  atribuições expiradas.

  RPCs do lojista (authenticated): get_my_marketing_email_optin() e
  set_my_marketing_email_optin(boolean), para a preferência em Conta.
*/

-- ---------------------------------------------------------------- settings
CREATE TABLE IF NOT EXISTS email_marketing_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  sending_enabled boolean NOT NULL DEFAULT false,
  marketing_from_email text NOT NULL DEFAULT 'novidades@vitrineturbo.com',
  marketing_from_name text NOT NULL DEFAULT 'VitrineTurbo',
  transactional_from_email text NOT NULL DEFAULT 'nao-responda@vitrineturbo.com',
  transactional_from_name text NOT NULL DEFAULT 'VitrineTurbo',
  reply_to text,
  daily_limit integer NOT NULL DEFAULT 70 CHECK (daily_limit BETWEEN 1 AND 100000),
  daily_marketing_per_user integer NOT NULL DEFAULT 1 CHECK (daily_marketing_per_user BETWEEN 1 AND 10),
  weekly_marketing_per_user integer NOT NULL DEFAULT 3 CHECK (weekly_marketing_per_user BETWEEN 1 AND 30),
  window_start_hour integer NOT NULL DEFAULT 8 CHECK (window_start_hour BETWEEN 0 AND 23),
  window_end_hour integer NOT NULL DEFAULT 20 CHECK (window_end_hour BETWEEN 1 AND 24),
  app_url text NOT NULL DEFAULT 'https://vitrineturbo.com',
  footer_text text NOT NULL DEFAULT 'VitrineTurbo · vitrineturbo.com',
  webhook_secret text NOT NULL DEFAULT '',
  unsubscribe_secret text NOT NULL DEFAULT (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  last_run_at timestamptz,
  last_run_summary jsonb,
  last_run_error text,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO email_marketing_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------- automations
CREATE TABLE IF NOT EXISTS email_automations (
  key text PRIMARY KEY,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  category text NOT NULL CHECK (category IN ('marketing', 'transactional')),
  enabled boolean NOT NULL DEFAULT false,
  enabled_at timestamptz,
  position integer NOT NULL DEFAULT 0,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS email_automation_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  automation_key text NOT NULL REFERENCES email_automations(key) ON DELETE CASCADE,
  position integer NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  delay_hours integer NOT NULL,
  subject text NOT NULL,
  preheader text NOT NULL DEFAULT '',
  heading text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  button_label text NOT NULL DEFAULT '',
  button_target text NOT NULL DEFAULT 'nenhum'
    CHECK (button_target IN ('nenhum', 'painel', 'planos', 'assinatura', 'loja')),
  offer_id uuid REFERENCES promotional_offers(id) ON DELETE SET NULL,
  offer_valid_hours integer NOT NULL DEFAULT 72 CHECK (offer_valid_hours BETWEEN 1 AND 2160),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (automation_key, position)
);

CREATE TABLE IF NOT EXISTS email_automation_enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  automation_key text NOT NULL REFERENCES email_automations(key) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cycle_key text NOT NULL,
  anchor_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'exited')),
  exit_reason text,
  next_position integer NOT NULL DEFAULT 1,
  next_due_at timestamptz,
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (automation_key, user_id, cycle_key)
);

CREATE INDEX IF NOT EXISTS email_enrollments_due_idx
  ON email_automation_enrollments (next_due_at) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS email_enrollments_user_idx
  ON email_automation_enrollments (user_id);

-- ---------------------------------------------------------------- messages
CREATE TABLE IF NOT EXISTS email_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  email text NOT NULL,
  automation_key text,
  step_id uuid REFERENCES email_automation_steps(id) ON DELETE SET NULL,
  enrollment_id uuid REFERENCES email_automation_enrollments(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('marketing', 'transactional', 'test')),
  subject text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'sent', 'failed', 'skipped', 'delivered', 'bounced', 'complained')),
  skip_reason text,
  error text,
  resend_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  delivered_at timestamptz,
  opened_at timestamptz,
  clicked_at timestamptz,
  bounced_at timestamptz,
  complained_at timestamptz,
  UNIQUE (enrollment_id, step_id)
);

CREATE INDEX IF NOT EXISTS email_messages_sent_at_idx ON email_messages (sent_at);
CREATE INDEX IF NOT EXISTS email_messages_user_idx ON email_messages (user_id, sent_at);
CREATE INDEX IF NOT EXISTS email_messages_step_idx ON email_messages (step_id);

CREATE TABLE IF NOT EXISTS email_events (
  id bigserial PRIMARY KEY,
  resend_id text,
  type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS email_events_resend_id_idx ON email_events (resend_id);

CREATE TABLE IF NOT EXISTS email_suppressions (
  email text PRIMARY KEY CHECK (email = lower(email)),
  reason text NOT NULL CHECK (reason IN ('unsubscribe', 'bounce', 'complaint', 'manual')),
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  details text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- offers
ALTER TABLE offer_user_assignments ADD COLUMN IF NOT EXISTS expires_at timestamptz;

-- ---------------------------------------------------------------- security
ALTER TABLE email_marketing_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_automations ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_automation_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_automation_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_suppressions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON email_marketing_settings, email_automations, email_automation_steps,
  email_automation_enrollments, email_messages, email_events, email_suppressions
  FROM anon, authenticated;
REVOKE ALL ON SEQUENCE email_events_id_seq FROM anon, authenticated;

-- Preferência do próprio lojista (tela Conta). Descadastro = linha
-- 'unsubscribe' em email_suppressions; devolução/reclamação não são apagadas
-- por aqui.
CREATE OR REPLACE FUNCTION public.get_my_marketing_email_optin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOT EXISTS (
    SELECT 1
    FROM email_suppressions s
    JOIN users u ON lower(u.email) = s.email
    WHERE u.id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.set_my_marketing_email_optin(p_optin boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
BEGIN
  SELECT lower(email) INTO v_email FROM users WHERE id = auth.uid();
  IF v_email IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  IF p_optin THEN
    DELETE FROM email_suppressions WHERE email = v_email AND reason IN ('unsubscribe', 'manual');
  ELSE
    INSERT INTO email_suppressions (email, reason, user_id, details)
    VALUES (v_email, 'unsubscribe', auth.uid(), 'Preferência na tela Conta')
    ON CONFLICT (email) DO NOTHING;
  END IF;

  RETURN NOT EXISTS (SELECT 1 FROM email_suppressions WHERE email = v_email);
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_marketing_email_optin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_my_marketing_email_optin(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_marketing_email_optin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_my_marketing_email_optin(boolean) TO authenticated;

-- ---------------------------------------------------------------- seed
INSERT INTO email_automations (key, name, description, category, position) VALUES
  ('boas_vindas', 'Boas-vindas e ativação',
   'Para quem acabou de se cadastrar e ainda não pagou. Só entra quem se cadastrar depois que a automação for ligada. Sai na hora em que o lojista assina.',
   'marketing', 1),
  ('renovacao', 'Renovação',
   'Avisa 7, 3 e 1 dia antes do vencimento da assinatura. Sai quando o lojista renova.',
   'transactional', 2),
  ('pagamento_recusado', 'Pagamento recusado',
   'Quando uma cobrança é recusada: avisa na hora, depois de 2 e de 5 dias. Sai quando o pagamento é aprovado.',
   'transactional', 3)
ON CONFLICT (key) DO NOTHING;

INSERT INTO email_automation_steps
  (automation_key, position, delay_hours, subject, preheader, heading, body, button_label, button_target)
VALUES
  ('boas_vindas', 1, 0,
   'Sua loja no VitrineTurbo começou, {{nome}}',
   'O próximo passo leva poucos minutos.',
   'Boas-vindas ao VitrineTurbo!',
   E'Olá, {{nome}}!\n\nSua conta está criada e a {{loja}} já tem um endereço próprio: {{link_loja}}\n\nO próximo passo é cadastrar seus primeiros produtos. Com 5 produtos com foto, sua vitrine já fica pronta para mostrar aos clientes.\n\nQualquer dúvida, é só responder este e-mail.',
   'Continuar minha loja', 'painel'),
  ('boas_vindas', 2, 24,
   'Falta pouco para a {{loja}} ficar pronta',
   'Três ajustes que fazem os clientes comprarem mais.',
   'Sua loja está quase pronta',
   E'Olá, {{nome}}!\n\nFalta pouco para a {{loja}} ficar pronta para receber clientes. No painel, o guia de primeiros passos mostra exatamente o que falta.\n\nTrês dicas que fazem diferença:\n• Use fotos claras, com fundo limpo.\n• Mostre o preço: quem vê o preço chama no WhatsApp com mais vontade de comprar.\n• Organize os produtos em categorias.',
   'Ver o que falta', 'painel'),
  ('boas_vindas', 3, 72,
   'Como seus clientes vão ver a {{loja}}',
   'Um link só, com todos os seus produtos.',
   'Sua vitrine, do jeito que o cliente vê',
   E'Olá, {{nome}}!\n\nQuando sua loja estiver no ar, seus clientes vão ver todos os produtos num link só, escolher pelo celular e chamar você no WhatsApp com o pedido pronto.\n\nVocê pode divulgar esse link na bio do Instagram, no status do WhatsApp e nos grupos de clientes.\n\nPara colocar a loja no ar, é só escolher um plano.',
   'Ver os planos', 'planos'),
  ('boas_vindas', 4, 120,
   'Um desconto para colocar a {{loja}} no ar',
   'Desconto de {{oferta_desconto}} por tempo limitado.',
   '{{oferta_desconto}} de desconto para você',
   E'Olá, {{nome}}!\n\nSeparamos um desconto de {{oferta_desconto}} para você colocar sua loja no ar.\n\nEle vale até {{oferta_validade}}. Depois disso, o preço volta ao normal.',
   'Usar meu desconto', 'planos'),
  ('boas_vindas', 5, 168,
   'Último dia do seu desconto de {{oferta_desconto}}',
   'Depois de {{oferta_validade}} o preço volta ao normal.',
   'Seu desconto acaba hoje',
   E'Olá, {{nome}}!\n\nSeu desconto de {{oferta_desconto}} acaba em {{oferta_validade}}.\n\nSua loja está esperando só isso para entrar no ar.',
   'Usar meu desconto', 'planos'),
  ('boas_vindas', 6, 336,
   '{{nome}}, o que faltou?',
   'Uma frase sua ajuda a melhorar o VitrineTurbo.',
   'Podemos ajudar?',
   E'Olá, {{nome}}!\n\nPercebemos que a {{loja}} ainda não foi para o ar. Queremos entender o motivo para melhorar o VitrineTurbo.\n\nPode responder este e-mail com uma frase? Foi o preço, alguma dúvida, falta de tempo ou outra coisa? Lemos todas as respostas.',
   '', 'nenhum'),

  ('renovacao', 1, -168,
   'Sua assinatura do VitrineTurbo vence em 7 dias',
   'Renove para a {{loja}} continuar no ar.',
   'Sua assinatura vence em {{data_vencimento}}',
   E'Olá, {{nome}}!\n\nA assinatura da {{loja}} vence em {{data_vencimento}}. Renove antes dessa data para a loja continuar no ar sem interrupção.',
   'Renovar agora', 'assinatura'),
  ('renovacao', 2, -72,
   'Faltam 3 dias para sua assinatura vencer',
   'Depois do vencimento a loja sai do ar.',
   'Faltam 3 dias',
   E'Olá, {{nome}}!\n\nA assinatura da {{loja}} vence em {{data_vencimento}}. Se ela vencer, a loja sai do ar para os seus clientes até a renovação.',
   'Renovar agora', 'assinatura'),
  ('renovacao', 3, -24,
   'Sua assinatura vence amanhã',
   'Renove hoje e a {{loja}} não sai do ar.',
   'Sua assinatura vence amanhã',
   E'Olá, {{nome}}!\n\nA assinatura da {{loja}} vence amanhã, {{data_vencimento}}. Renove hoje para seus clientes continuarem encontrando a loja.',
   'Renovar agora', 'assinatura'),

  ('pagamento_recusado', 1, 0,
   'Não conseguimos processar o pagamento da sua assinatura',
   'Atualize a forma de pagamento para a loja continuar no ar.',
   'O pagamento foi recusado',
   E'Olá, {{nome}}!\n\nA cobrança da assinatura da {{loja}} foi recusada. Isso costuma acontecer por cartão vencido, limite ou bloqueio do banco.\n\nAtualize a forma de pagamento para a loja continuar no ar.',
   'Atualizar pagamento', 'assinatura'),
  ('pagamento_recusado', 2, 48,
   'Lembrete: o pagamento da sua assinatura continua pendente',
   'Leva menos de um minuto para resolver.',
   'O pagamento continua pendente',
   E'Olá, {{nome}}!\n\nAinda não conseguimos cobrar a assinatura da {{loja}}. Atualize a forma de pagamento para evitar que a loja saia do ar.',
   'Atualizar pagamento', 'assinatura'),
  ('pagamento_recusado', 3, 120,
   'Último aviso sobre o pagamento da sua assinatura',
   'Sem o pagamento, a loja pode sair do ar.',
   'Último aviso',
   E'Olá, {{nome}}!\n\nO pagamento da assinatura da {{loja}} continua pendente. Sem ele, a loja pode sair do ar para os seus clientes.\n\nSe precisar de ajuda, é só responder este e-mail.',
   'Atualizar pagamento', 'assinatura')
ON CONFLICT (automation_key, position) DO NOTHING;
