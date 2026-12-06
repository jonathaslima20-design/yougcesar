/*
  # Central de E-mails — Fases 0 (resto), 2, 3 e 4

  Fase 0: preferências por categoria (novidades, dicas, ofertas).
    - email_preferences: uma linha por lojista; sem linha = aceita tudo.
    - Cada automação e campanha de marketing tem um "topic"; desligar
      "ofertas" não desliga cobrança.

  Fase 2: campanhas e medição.
    - email_segments: públicos salvos (regras em jsonb).
    - email_campaigns + email_campaign_recipients: envio avulso, agendado, com
      lista congelada na hora do envio, lotes, pausa, cancelamento, teste A/B
      de assunto ou conteúdo e canal opcional no sino.
    - email_attributed_payments(): pagamento aprovado em até 7 dias depois de
      um clique em e-mail conta como conversão daquele e-mail.

  Fase 3: editor e automações restantes.
    - Conteúdo por blocos (jsonb) em templates, passos e campanhas.
    - email_templates + email_template_versions (voltar atrás).
    - Automações B (vitrine pronta), C (checkout abandonado), F (reconquista),
      G (inatividade), H (marcos: 1ª venda, 100 visitas, 30 dias) e
      I (resumo mensal), com textos prontos e desligadas.
    - Funções de apoio só para o service role: resumo do mês da loja e marco
      de visitas.

  Fase 4: otimização.
    - Grupo de controle por automação (control_percent).
    - Teste A/B por passo de automação (variant_b, ab_winner).
    - Traduções (es/en) por passo e campanha (translations jsonb).
    - Melhor horário por lojista: calculado no envio a partir dos cliques.

  Tudo continua desligado até o admin ligar.
*/

-- ---------------------------------------------------------------- settings
ALTER TABLE email_marketing_settings
  ADD COLUMN IF NOT EXISTS monthly_limit integer NOT NULL DEFAULT 3000 CHECK (monthly_limit BETWEEN 1 AND 10000000);

-- ---------------------------------------------------------------- preferências
CREATE TABLE IF NOT EXISTS email_preferences (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  novidades boolean NOT NULL DEFAULT true,
  dicas boolean NOT NULL DEFAULT true,
  ofertas boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- automações
ALTER TABLE email_automations
  ADD COLUMN IF NOT EXISTS topic text CHECK (topic IN ('novidades', 'dicas', 'ofertas')),
  ADD COLUMN IF NOT EXISTS control_percent integer NOT NULL DEFAULT 0 CHECK (control_percent BETWEEN 0 AND 50),
  ADD COLUMN IF NOT EXISTS max_lateness_hours integer CHECK (max_lateness_hours BETWEEN 1 AND 720),
  ADD COLUMN IF NOT EXISTS group_label text;

ALTER TABLE email_automation_steps
  ADD COLUMN IF NOT EXISTS blocks jsonb,
  ADD COLUMN IF NOT EXISTS ab_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS variant_b jsonb,
  ADD COLUMN IF NOT EXISTS ab_winner text CHECK (ab_winner IN ('a', 'b')),
  ADD COLUMN IF NOT EXISTS translations jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE email_automation_steps DROP CONSTRAINT IF EXISTS email_automation_steps_button_target_check;
ALTER TABLE email_automation_steps ADD CONSTRAINT email_automation_steps_button_target_check
  CHECK (button_target IN ('nenhum', 'painel', 'planos', 'assinatura', 'loja', 'url'));

ALTER TABLE email_automation_enrollments
  ADD COLUMN IF NOT EXISTS is_control boolean NOT NULL DEFAULT false;

-- ---------------------------------------------------------------- templates
CREATE TABLE IF NOT EXISTS email_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT 'marketing' CHECK (category IN ('marketing', 'transactional')),
  language text NOT NULL DEFAULT 'pt' CHECK (language IN ('pt', 'es', 'en')),
  subject text NOT NULL DEFAULT '',
  preheader text NOT NULL DEFAULT '',
  blocks jsonb NOT NULL DEFAULT '[]'::jsonb,
  version integer NOT NULL DEFAULT 1,
  archived boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS email_template_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES email_templates(id) ON DELETE CASCADE,
  version integer NOT NULL,
  subject text NOT NULL DEFAULT '',
  preheader text NOT NULL DEFAULT '',
  blocks jsonb NOT NULL DEFAULT '[]'::jsonb,
  saved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  saved_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (template_id, version)
);

-- ---------------------------------------------------------------- públicos
CREATE TABLE IF NOT EXISTS email_segments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  rules jsonb NOT NULL DEFAULT '{"match":"all","conditions":[]}'::jsonb,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- campanhas
CREATE TABLE IF NOT EXISTS email_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'scheduled', 'sending', 'paused', 'sent', 'canceled')),
  topic text NOT NULL DEFAULT 'novidades' CHECK (topic IN ('novidades', 'dicas', 'ofertas')),
  subject text NOT NULL DEFAULT '',
  preheader text NOT NULL DEFAULT '',
  blocks jsonb NOT NULL DEFAULT '[]'::jsonb,
  translations jsonb NOT NULL DEFAULT '{}'::jsonb,
  ab_mode text NOT NULL DEFAULT 'none' CHECK (ab_mode IN ('none', 'assunto', 'conteudo')),
  variant_b jsonb,
  ab_test_percent integer NOT NULL DEFAULT 20 CHECK (ab_test_percent BETWEEN 2 AND 100),
  ab_wait_hours integer NOT NULL DEFAULT 4 CHECK (ab_wait_hours BETWEEN 1 AND 72),
  ab_metric text NOT NULL DEFAULT 'clique' CHECK (ab_metric IN ('clique', 'abertura')),
  ab_winner text CHECK (ab_winner IN ('a', 'b')),
  ab_decided_at timestamptz,
  segment_id uuid REFERENCES email_segments(id) ON DELETE SET NULL,
  rules jsonb NOT NULL DEFAULT '{"match":"all","conditions":[]}'::jsonb,
  offer_id uuid REFERENCES promotional_offers(id) ON DELETE SET NULL,
  offer_valid_hours integer NOT NULL DEFAULT 72 CHECK (offer_valid_hours BETWEEN 1 AND 2160),
  channels text[] NOT NULL DEFAULT ARRAY['email']::text[],
  bell_title text,
  bell_message text,
  scheduled_at timestamptz,
  best_time boolean NOT NULL DEFAULT false,
  recipients_count integer NOT NULL DEFAULT 0,
  bell_count integer NOT NULL DEFAULT 0,
  started_at timestamptz,
  finished_at timestamptz,
  canceled_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (channels <@ ARRAY['email', 'sino']::text[] AND cardinality(channels) > 0)
);

CREATE INDEX IF NOT EXISTS email_campaigns_status_idx ON email_campaigns (status, scheduled_at);

CREATE TABLE IF NOT EXISTS email_campaign_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES email_campaigns(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email text NOT NULL,
  variant text CHECK (variant IN ('a', 'b')),
  phase text NOT NULL DEFAULT 'unico' CHECK (phase IN ('unico', 'teste', 'restante')),
  send_after timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'skipped', 'failed')),
  skip_reason text,
  message_id uuid,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, user_id)
);

CREATE INDEX IF NOT EXISTS email_campaign_recipients_due_idx
  ON email_campaign_recipients (campaign_id, send_after) WHERE status = 'pending';

-- ---------------------------------------------------------------- mensagens
ALTER TABLE email_messages
  ADD COLUMN IF NOT EXISTS campaign_id uuid REFERENCES email_campaigns(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS campaign_recipient_id uuid UNIQUE REFERENCES email_campaign_recipients(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS variant text CHECK (variant IN ('a', 'b')),
  ADD COLUMN IF NOT EXISTS language text;

CREATE INDEX IF NOT EXISTS email_messages_campaign_idx ON email_messages (campaign_id);
CREATE INDEX IF NOT EXISTS email_messages_clicked_idx ON email_messages (user_id, clicked_at) WHERE clicked_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS email_messages_email_idx ON email_messages (email);
CREATE INDEX IF NOT EXISTS email_suppressions_created_idx ON email_suppressions (created_at);

-- ---------------------------------------------------------------- segurança
ALTER TABLE email_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_template_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_segments ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_campaign_recipients ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON email_preferences, email_templates, email_template_versions, email_segments,
  email_campaigns, email_campaign_recipients
  FROM anon, authenticated;

-- ---------------------------------------------------------------- RPCs do lojista
-- Preferências da tela Conta. "all_marketing" = não está descadastrado.
CREATE OR REPLACE FUNCTION public.get_my_email_preferences()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'all_marketing', NOT EXISTS (
      SELECT 1 FROM email_suppressions s WHERE s.email = lower(u.email)
    ),
    'blocked', EXISTS (
      SELECT 1 FROM email_suppressions s WHERE s.email = lower(u.email) AND s.reason IN ('bounce', 'complaint')
    ),
    'novidades', coalesce(p.novidades, true),
    'dicas', coalesce(p.dicas, true),
    'ofertas', coalesce(p.ofertas, true)
  )
  FROM users u
  LEFT JOIN email_preferences p ON p.user_id = u.id
  WHERE u.id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.set_my_email_preferences(p_novidades boolean, p_dicas boolean, p_ofertas boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  INSERT INTO email_preferences (user_id, novidades, dicas, ofertas, updated_at)
  VALUES (auth.uid(), coalesce(p_novidades, true), coalesce(p_dicas, true), coalesce(p_ofertas, true), now())
  ON CONFLICT (user_id) DO UPDATE
    SET novidades = EXCLUDED.novidades, dicas = EXCLUDED.dicas, ofertas = EXCLUDED.ofertas, updated_at = now();
  RETURN public.get_my_email_preferences();
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_email_preferences() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_my_email_preferences(boolean, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_email_preferences() TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_my_email_preferences(boolean, boolean, boolean) TO authenticated;

-- ---------------------------------------------------------------- funções do disparador (service role)

-- Base dos públicos: um lojista por linha com os dados que as regras usam.
CREATE OR REPLACE FUNCTION public.email_audience_base()
RETURNS TABLE (
  id uuid,
  email text,
  name text,
  plan_status text,
  billing_cycle text,
  niche_type text,
  language text,
  created_at timestamptz,
  last_login_at timestamptz,
  subscription_end_date date,
  storefront_ready_at timestamptz,
  onboarding_completed_steps text[],
  utm_source text,
  utm_campaign text,
  gclid text,
  fbclid text,
  referred_by uuid,
  managed_by_partner_id uuid,
  product_count integer,
  welcome_discount_used boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    u.id, lower(u.email), u.name, u.plan_status, u.billing_cycle, u.niche_type, u.language,
    u.created_at, u.last_login_at, u.subscription_end_date, u.storefront_ready_at,
    u.onboarding_completed_steps, u.utm_source, u.utm_campaign, u.gclid, u.fbclid,
    u.referred_by, u.managed_by_partner_id,
    coalesce(pc.n, 0)::integer,
    EXISTS (
      SELECT 1 FROM mp_payments mp
      JOIN promotional_offers po ON po.id = mp.offer_id
      WHERE mp.user_id = u.id AND mp.status = 'approved' AND po.contador_modo = 'apos_cadastro'
    )
  FROM users u
  LEFT JOIN (SELECT user_id, count(*) AS n FROM products GROUP BY user_id) pc ON pc.user_id = u.id
  WHERE u.role = 'corretor'
    AND coalesce(u.is_blocked, false) = false
    AND u.email IS NOT NULL AND u.email <> '';
$$;

-- Pagamentos aprovados desde p_since com o último clique em e-mail do mesmo
-- lojista nos 7 dias anteriores ao pagamento.
CREATE OR REPLACE FUNCTION public.email_attributed_payments(p_since timestamptz)
RETURNS TABLE (
  payment_id uuid,
  user_id uuid,
  amount_cents integer,
  paid_at timestamptz,
  message_id uuid,
  automation_key text,
  campaign_id uuid,
  step_id uuid,
  variant text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT mp.id, mp.user_id, mp.amount_cents, mp.created_at,
         m.id, m.automation_key, m.campaign_id, m.step_id, m.variant
  FROM mp_payments mp
  JOIN LATERAL (
    SELECT em.id, em.automation_key, em.campaign_id, em.step_id, em.variant
    FROM email_messages em
    WHERE em.user_id = mp.user_id
      AND em.clicked_at IS NOT NULL
      AND em.clicked_at <= mp.created_at
      AND em.clicked_at >= mp.created_at - interval '7 days'
      AND em.category <> 'test'
    ORDER BY em.clicked_at DESC
    LIMIT 1
  ) m ON true
  WHERE mp.status = 'approved'
    AND mp.created_at >= p_since;
$$;

-- Números do mês da loja para o resumo mensal (mesmas regras do painel).
CREATE OR REPLACE FUNCTION public.email_store_month_summary(p_user uuid, p_from timestamptz, p_to timestamptz)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
WITH my_products AS (
  SELECT id, title FROM products WHERE user_id = p_user
),
views AS (
  SELECT pv.property_id, pv.viewer_id
  FROM property_views pv
  WHERE pv.property_id IN (SELECT id FROM my_products)
    AND pv.viewed_at >= p_from AND pv.viewed_at < p_to
),
leads_period AS (
  SELECT l.name, l.email
  FROM leads l
  WHERE l.property_id IN (SELECT id FROM my_products)
    AND l.created_at >= p_from AND l.created_at < p_to
),
orders_period AS (
  SELECT o.status, o.order_type, o.payment_status, o.total
  FROM orders o
  WHERE o.store_owner_id = p_user
    AND o.created_at >= p_from AND o.created_at < p_to
    AND o.status <> 'cancelled'
),
top AS (
  SELECT p.title, count(*) AS n
  FROM views v JOIN my_products p ON p.id = v.property_id
  GROUP BY p.title
  ORDER BY count(*) DESC
  LIMIT 3
)
SELECT jsonb_build_object(
  'views', (SELECT count(*) FROM views),
  'visitors', (SELECT count(DISTINCT viewer_id) FROM views),
  'whatsapp_clicks', (SELECT count(*) FROM leads_period WHERE name = 'WhatsApp Contact' AND email = 'whatsapp@contact.com'),
  'orders', (SELECT count(*) FROM orders_period),
  'sales', (SELECT count(*) FROM orders_period
            WHERE status IN ('confirmed', 'preparing', 'shipped', 'delivered')
              AND (order_type = 'whatsapp' OR payment_status = 'approved')),
  'revenue', (SELECT coalesce(sum(total), 0) FROM orders_period
              WHERE status IN ('confirmed', 'preparing', 'shipped', 'delivered')
                AND (order_type = 'whatsapp' OR payment_status = 'approved')),
  'top_products', coalesce((SELECT jsonb_agg(jsonb_build_object('title', title, 'views', n)) FROM top), '[]'::jsonb)
);
$$;

-- Lojas que passaram de p_threshold visitas (produtos vistos) desde p_since.
CREATE OR REPLACE FUNCTION public.email_milestone_visits(p_threshold integer, p_since timestamptz)
RETURNS TABLE (user_id uuid, total bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.user_id, count(*) AS total
  FROM property_views pv
  JOIN products p ON p.id = pv.property_id
  JOIN users u ON u.id = p.user_id
  WHERE u.role = 'corretor' AND coalesce(u.is_blocked, false) = false
  GROUP BY p.user_id
  HAVING count(*) >= p_threshold
     AND count(*) FILTER (WHERE pv.viewed_at < p_since) < p_threshold;
$$;

REVOKE ALL ON FUNCTION public.email_audience_base() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.email_attributed_payments(timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.email_store_month_summary(uuid, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.email_milestone_visits(integer, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.email_audience_base() TO service_role;
GRANT EXECUTE ON FUNCTION public.email_attributed_payments(timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.email_store_month_summary(uuid, timestamptz, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.email_milestone_visits(integer, timestamptz) TO service_role;

-- ---------------------------------------------------------------- automações existentes
UPDATE email_automations SET topic = 'dicas', group_label = 'Conversão' WHERE key = 'boas_vindas';
UPDATE email_automations SET group_label = 'Cobrança' WHERE key IN ('renovacao', 'pagamento_recusado');

-- ---------------------------------------------------------------- automações novas
INSERT INTO email_automations (key, name, description, category, topic, position, group_label, max_lateness_hours) VALUES
  ('vitrine_pronta', 'Vitrine pronta e não publicada',
   'Para quem montou a vitrine (tem produtos e terminou a configuração) mas ainda não pagou. Só entra quem ficar pronto depois que a automação for ligada. Sai quando assina.',
   'marketing', 'dicas', 4, 'Conversão', 48),
  ('checkout_abandonado', 'Checkout abandonado',
   'Para quem abriu a escolha de plano ou começou a pagar e não concluiu. No máximo uma vez por semana. Sai quando assina.',
   'marketing', 'ofertas', 5, 'Conversão', 24),
  ('reconquista', 'Reconquista',
   'Para quem deixou a assinatura vencer (até 31 dias). 1, 7 e 30 dias depois. Sai quando reativa.',
   'marketing', 'ofertas', 6, 'Retenção', 72),
  ('inatividade', 'Inatividade',
   'Para assinantes que não entram no painel há 14 dias (até 75 dias). Repete com novidades 30 dias depois. Sai quando entra no painel.',
   'marketing', 'dicas', 7, 'Retenção', 168),
  ('marco_primeira_venda', 'Marco: primeira venda online',
   'Parabeniza a primeira venda paga pela vitrine e sugere o próximo passo.',
   'marketing', 'novidades', 8, 'Marcos', 168),
  ('marco_100_visitas', 'Marco: 100 visitas',
   'Quando a loja passa de 100 produtos vistos. Verificado de hora em hora.',
   'marketing', 'novidades', 9, 'Marcos', 168),
  ('marco_30_dias', 'Marco: 30 dias de assinatura',
   '30 dias depois do primeiro pagamento: parabéns e a próxima funcionalidade para usar.',
   'marketing', 'novidades', 10, 'Marcos', 168),
  ('resumo_mensal', 'Resumo mensal da loja',
   'Todo dia 1, às 10h, para assinantes ativos: visitas, cliques no WhatsApp, pedidos e produtos mais vistos do mês anterior. Lojas sem nenhum movimento são puladas.',
   'marketing', 'novidades', 11, 'Retenção', 168)
ON CONFLICT (key) DO NOTHING;

INSERT INTO email_automation_steps
  (automation_key, position, delay_hours, subject, preheader, heading, body, button_label, button_target)
VALUES
  ('vitrine_pronta', 1, 2,
   'A {{loja}} está pronta para ir ao ar',
   'Seus clientes já podem ver seus produtos.',
   'Sua vitrine está pronta!',
   E'Olá, {{nome}}!\n\nA {{loja}} já tem produtos e está pronta para receber clientes. Falta só um passo: colocar a loja no ar.\n\nDepois disso, você divulga o link {{link_loja}} e seus clientes escolhem pelo celular e chamam você no WhatsApp com o pedido pronto.',
   'Colocar minha loja no ar', 'planos'),
  ('vitrine_pronta', 2, 48,
   'Veja o que seus clientes vão encontrar na {{loja}}',
   'Seus produtos, num link só, prontos para vender.',
   'Seu cliente vai ver isso',
   E'Olá, {{nome}}!\n\nImagine seu cliente abrindo {{link_loja}}: todos os seus produtos organizados, com foto e preço, e um botão para falar com você no WhatsApp.\n\nSua vitrine já está montada. Para ela aparecer para os clientes, é só escolher um plano.',
   'Ver os planos', 'planos'),

  ('checkout_abandonado', 1, 1,
   'Ficou alguma dúvida, {{nome}}?',
   'Estamos aqui para ajudar você a colocar a loja no ar.',
   'Ficou alguma dúvida?',
   E'Olá, {{nome}}!\n\nVimos que você começou a escolher um plano para a {{loja}}, mas não concluiu.\n\nSe ficou alguma dúvida sobre os planos ou o pagamento, é só responder este e-mail. Se foi só falta de tempo, seu plano está a um clique.',
   'Continuar de onde parei', 'planos'),
  ('checkout_abandonado', 2, 24,
   'Pix ou cartão: escolha como pagar e coloque a {{loja}} no ar',
   'Pagamento rápido e seguro.',
   'Formas de pagamento',
   E'Olá, {{nome}}!\n\nVocê pode pagar sua assinatura com Pix, que é aprovado na hora, ou com cartão de crédito.\n\nSe preferir falar com alguém, responda este e-mail e nossa equipe ajuda você.',
   'Escolher meu plano', 'planos'),

  ('reconquista', 1, 24,
   'A {{loja}} saiu do ar',
   'Seus clientes não conseguem mais ver seus produtos.',
   'Sua loja saiu do ar',
   E'Olá, {{nome}}!\n\nSua assinatura venceu e a {{loja}} saiu do ar. Seus produtos continuam salvos: basta renovar para a loja voltar na hora, do jeito que estava.',
   'Reativar minha loja', 'assinatura'),
  ('reconquista', 2, 168,
   'Seus clientes ainda procuram a {{loja}}',
   'Tudo continua salvo e pronto para voltar.',
   'Sua loja faz falta',
   E'Olá, {{nome}}!\n\nFaz uma semana que a {{loja}} saiu do ar. Seus produtos, fotos e configurações continuam salvos.\n\nReative sua assinatura e volte a receber pedidos pelo WhatsApp.',
   'Reativar minha loja', 'assinatura'),
  ('reconquista', 3, 720,
   'Um desconto para a {{loja}} voltar',
   'Desconto de {{oferta_desconto}} por tempo limitado.',
   '{{oferta_desconto}} de desconto para voltar',
   E'Olá, {{nome}}!\n\nQueremos a {{loja}} de volta. Separamos um desconto de {{oferta_desconto}} para você reativar sua loja.\n\nEle vale até {{oferta_validade}}.',
   'Voltar com desconto', 'planos'),

  ('inatividade', 1, 0,
   '3 ações rápidas para vender mais com a {{loja}}',
   'Leva menos de 10 minutos.',
   'Três ações rápidas',
   E'Olá, {{nome}}!\n\nFaz alguns dias que você não entra no painel. Separamos três ações rápidas que trazem mais clientes:\n\n• Coloque o link {{link_loja}} na bio do Instagram.\n• Destaque seus produtos em oferta na página inicial da loja.\n• Compartilhe a loja no status do WhatsApp.',
   'Abrir meu painel', 'painel'),
  ('inatividade', 2, 720,
   'Novidades no VitrineTurbo para a {{loja}}',
   'O que mudou desde a sua última visita.',
   'Tem novidade no VitrineTurbo',
   E'Olá, {{nome}}!\n\nLançamos melhorias para você vender mais: pagamentos online, cupons de desconto e muito mais.\n\nEntre no painel e confira.',
   'Ver as novidades', 'painel'),

  ('marco_primeira_venda', 1, 0,
   'Parabéns pela primeira venda online, {{nome}}!',
   'A {{loja}} acabou de vender pela internet.',
   'Primeira venda online!',
   E'Olá, {{nome}}!\n\nA {{loja}} fez a primeira venda paga pela vitrine. Parabéns!\n\nPróximo passo: crie um cupom de desconto para clientes que voltam a comprar. É uma das formas mais simples de vender de novo.',
   'Abrir meu painel', 'painel'),
  ('marco_100_visitas', 1, 0,
   'A {{loja}} passou de 100 visitas!',
   'Seus produtos estão sendo vistos.',
   '100 visitas!',
   E'Olá, {{nome}}!\n\nOs produtos da {{loja}} já foram vistos mais de 100 vezes. Seus clientes estão chegando!\n\nDica: com pagamentos online, quem visita pode comprar na hora, sem esperar você responder no WhatsApp.',
   'Ver meu painel', 'painel'),
  ('marco_30_dias', 1, 0,
   '1 mês de {{loja}} no ar',
   'Obrigado por vender com o VitrineTurbo.',
   'Um mês de loja no ar!',
   E'Olá, {{nome}}!\n\nFaz 30 dias que a {{loja}} está no ar. Obrigado por confiar no VitrineTurbo!\n\nSabia que você ganha desconto indicando outros lojistas? Seu link de indicação fica no painel.',
   'Ver meu link de indicação', 'painel'),

  ('resumo_mensal', 1, 0,
   'Como foi o mês da {{loja}}',
   '{{visitas_mes}} visitas e {{cliques_whatsapp_mes}} cliques no WhatsApp em {{mes}}.',
   'O mês da {{loja}} em números',
   E'Olá, {{nome}}!\n\nVeja como foi {{mes}} na sua loja:',
   'Ver meu painel', 'painel')
ON CONFLICT (automation_key, position) DO NOTHING;

-- O resumo mensal usa o bloco de números: grava os blocos prontos.
UPDATE email_automation_steps
SET blocks = jsonb_build_array(
  jsonb_build_object('type', 'heading', 'text', 'O mês da {{loja}} em números'),
  jsonb_build_object('type', 'text', 'text', E'Olá, {{nome}}!\n\nVeja como foi {{mes}} na sua loja:'),
  jsonb_build_object('type', 'summary'),
  jsonb_build_object('type', 'text', 'text', 'Quer mais visitas no próximo mês? Divulgue {{link_loja}} no Instagram e no status do WhatsApp.'),
  jsonb_build_object('type', 'button', 'label', 'Ver meu painel', 'target', 'painel')
)
WHERE automation_key = 'resumo_mensal' AND position = 1 AND blocks IS NULL;

-- ---------------------------------------------------------------- templates prontos
INSERT INTO email_templates (name, description, category, subject, preheader, blocks)
SELECT * FROM (VALUES
  ('Novidade do produto', 'Anúncio de uma funcionalidade nova, com imagem e botão.', 'marketing',
   'Novidade no VitrineTurbo para a {{loja}}', 'Uma melhoria para você vender mais.',
   jsonb_build_array(
     jsonb_build_object('type', 'heading', 'text', 'Tem novidade no VitrineTurbo'),
     jsonb_build_object('type', 'text', 'text', E'Olá, {{nome|lojista}}!\n\nAcabamos de lançar uma melhoria para a {{loja}}. Conte aqui o que mudou e por que ajuda a vender mais.'),
     jsonb_build_object('type', 'button', 'label', 'Experimentar agora', 'target', 'painel')
   )),
  ('Oferta com cupom', 'Desconto em destaque com prazo, para quem ainda não assinou.', 'marketing',
   '{{oferta_desconto}} de desconto para colocar a {{loja}} no ar', 'Vale até {{oferta_validade}}.',
   jsonb_build_array(
     jsonb_build_object('type', 'heading', 'text', 'Um desconto especial para você'),
     jsonb_build_object('type', 'text', 'text', E'Olá, {{nome|lojista}}!\n\nSeparamos um desconto para você colocar sua loja no ar.'),
     jsonb_build_object('type', 'coupon', 'title', 'Seu desconto'),
     jsonb_build_object('type', 'button', 'label', 'Usar meu desconto', 'target', 'planos')
   )),
  ('Depoimento de lojista', 'História de um lojista que vende com o VitrineTurbo.', 'marketing',
   'Como a loja de um lojista como você vende pelo WhatsApp', 'Uma história real.',
   jsonb_build_array(
     jsonb_build_object('type', 'heading', 'text', 'Quem usa, recomenda'),
     jsonb_build_object('type', 'testimonial', 'quote', 'Escreva aqui o depoimento do lojista.', 'author', 'Nome do lojista, nome da loja'),
     jsonb_build_object('type', 'stores', 'title', 'Veja lojas no ar', 'items', '[]'::jsonb),
     jsonb_build_object('type', 'button', 'label', 'Montar minha loja', 'target', 'painel')
   ))
) AS t(name, description, category, subject, preheader, blocks)
WHERE NOT EXISTS (SELECT 1 FROM email_templates);
