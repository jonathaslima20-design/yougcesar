import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Mail, Loader, Copy, Check, CircleCheck, CircleAlert, Send, ExternalLink } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { PasswordInput } from '@/components/ui/password-input';
import { getEmailConfig, saveEmailConfig, sendTestEmail, type EmailAdminState } from '@/lib/emailAdmin';
import { BUYER_EMAIL_CODE_ENABLED } from '@/lib/buyerEmailCodeFlag';

function formatDate(value: string | null): string {
  if (!value) return '—';
  return new Date(value).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

const DOMAIN_STATUS_LABEL: Record<string, string> = {
  verified: 'Verificado',
  pending: 'Aguardando DNS',
  not_started: 'DNS não configurado',
  failed: 'Falhou',
  temporary_failure: 'Falha temporária',
  not_found: 'Domínio não cadastrado no Resend',
};

function StatusRow({ ok, label, detail }: { ok: boolean; label: string; detail?: string }) {
  return (
    <div className="flex items-start gap-2.5 py-1.5">
      {ok ? (
        <CircleCheck className="h-4 w-4 mt-0.5 text-green-600 shrink-0" />
      ) : (
        <CircleAlert className="h-4 w-4 mt-0.5 text-amber-500 shrink-0" />
      )}
      <div className="text-sm">
        <p>{label}</p>
        {detail && <p className="text-xs text-muted-foreground break-all">{detail}</p>}
      </div>
    </div>
  );
}

export default function EmailProviderPage() {
  const [state, setState] = useState<EmailAdminState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [copied, setCopied] = useState(false);

  const [enabled, setEnabled] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [fromEmail, setFromEmail] = useState('');
  const [fromName, setFromName] = useState('VitrineTurbo');
  const [replyTo, setReplyTo] = useState('');
  const [testTo, setTestTo] = useState('');

  const load = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const result = await getEmailConfig();
      setState(result);
      setEnabled(result.config.enabled);
      setFromEmail(result.config.from_email);
      setFromName(result.config.from_name);
      setReplyTo(result.config.reply_to || '');
      setTestTo((prev) => prev || result.admin_email || '');
      setApiKey('');
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Erro ao carregar');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      await saveEmailConfig({
        enabled,
        api_key: apiKey.trim() || undefined,
        from_email: fromEmail,
        from_name: fromName,
        reply_to: replyTo,
      });
      toast.success('Configuração salva');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erro ao salvar');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      const result = await sendTestEmail(testTo);
      toast.success(`E-mail de teste enviado para ${result.to}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erro ao enviar teste');
    } finally {
      setTesting(false);
      load();
    }
  };

  if (loading && !state) {
    return (
      <div className="container mx-auto p-4 md:p-6 max-w-3xl flex items-center justify-center py-24">
        <Loader className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (loadError && !state) {
    return (
      <div className="container mx-auto p-4 md:p-6 max-w-3xl space-y-3">
        <h1 className="text-2xl font-bold">E-mail (Resend)</h1>
        <Card>
          <CardContent className="pt-6 space-y-2 text-sm">
            <p className="text-destructive">{loadError}</p>
            <p className="text-muted-foreground">
              Se a tela nunca carregou, falta publicar a migração <code>email_provider_config</code> e as edge
              functions <code>email-admin</code> e <code>send-auth-email</code> no Supabase.
            </p>
            <Button variant="outline" size="sm" onClick={load}>
              Tentar de novo
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!state) return null;
  const { config, domain } = state;
  const domainOk = domain?.status === 'verified';
  const unsaved =
    enabled !== config.enabled ||
    !!apiKey.trim() ||
    fromEmail !== config.from_email ||
    fromName !== config.from_name ||
    replyTo !== (config.reply_to || '');

  return (
    <div className="container mx-auto p-4 md:p-6 space-y-6 max-w-3xl">
      <div className="flex items-center gap-3">
        <Mail className="h-6 w-6" />
        <div>
          <h1 className="text-2xl font-bold">E-mail (Resend)</h1>
          <p className="text-sm text-muted-foreground">
            Envio dos e-mails de acesso: código de 6 dígitos do comprador e recuperação de senha. Sai com o nome e
            o logo da loja quando o pedido vem de uma vitrine.
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Situação</CardTitle>
        </CardHeader>
        <CardContent className="divide-y">
          <StatusRow ok={config.has_api_key} label={config.has_api_key ? `Chave de API salva (${config.api_key_masked})` : 'Chave de API não informada'} />
          <StatusRow
            ok={domainOk}
            label={
              domain
                ? `Domínio ${domain.domain}: ${DOMAIN_STATUS_LABEL[domain.status] || domain.status}`
                : 'Domínio do remetente não conferido'
            }
            detail={!domain && config.has_api_key ? 'A chave pode não ter permissão de leitura de domínios (crie com "Full access"), ou o remetente está vazio.' : undefined}
          />
          <StatusRow
            ok={state.hook_secret_configured}
            label={state.hook_secret_configured ? 'Segredo do hook configurado no Supabase' : 'Hook de e-mail ainda não registrado no Supabase'}
            detail={state.hook_secret_configured ? undefined : 'Siga o passo 4 abaixo (uma vez só).'}
          />
          <StatusRow ok={config.enabled} label={config.enabled ? 'Envio ativado' : 'Envio desativado'} />
          <StatusRow
            ok={BUYER_EMAIL_CODE_ENABLED}
            label={BUYER_EMAIL_CODE_ENABLED ? 'Código por e-mail ligado na loja' : 'Código por e-mail ainda desligado no app'}
            detail={
              BUYER_EMAIL_CODE_ENABLED
                ? undefined
                : 'Depois do teste dar certo, a chave BUYER_EMAIL_CODE_ENABLED (src/lib/buyerEmailCodeFlag.ts) precisa ser ligada e publicada.'
            }
          />
          {config.last_sent_at && <StatusRow ok label="Último e-mail de acesso enviado" detail={formatDate(config.last_sent_at)} />}
          {config.last_send_error && (
            <StatusRow ok={false} label={`Último erro de envio (${formatDate(config.last_send_error_at)})`} detail={config.last_send_error} />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="text-lg">Configuração</CardTitle>
            <CardDescription>Desligado, os e-mails de acesso não são enviados.</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="email-enabled" className="text-sm">
              {enabled ? 'Ativo' : 'Inativo'}
            </Label>
            <Switch id="email-enabled" checked={enabled} onCheckedChange={setEnabled} />
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="resend-key">Chave de API do Resend</Label>
            <PasswordInput
              id="resend-key"
              placeholder={config.has_api_key ? `${config.api_key_masked} (deixe vazio para manter)` : 're_...'}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              autoComplete="off"
            />
            <a
              href="https://resend.com/api-keys"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:underline"
            >
              Criar chave no Resend <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="from-email">E-mail do remetente</Label>
              <Input
                id="from-email"
                type="email"
                placeholder="nao-responda@vitrineturbo.com"
                value={fromEmail}
                onChange={(e) => setFromEmail(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">Precisa ser de um domínio verificado no Resend.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="from-name">Nome do remetente</Label>
              <Input id="from-name" value={fromName} onChange={(e) => setFromName(e.target.value)} />
              <p className="text-xs text-muted-foreground">Quando o e-mail é de uma loja, vai o nome da loja.</p>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="reply-to">Responder para (opcional)</Label>
            <Input
              id="reply-to"
              type="email"
              placeholder="suporte@vitrineturbo.com"
              value={replyTo}
              onChange={(e) => setReplyTo(e.target.value)}
            />
          </div>
          <div className="flex justify-end">
            <Button onClick={handleSave} disabled={saving || !unsaved}>
              {saving && <Loader className="mr-2 h-4 w-4 animate-spin" />}
              Salvar
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Enviar teste</CardTitle>
          <CardDescription>
            Manda um e-mail direto pelo Resend com a configuração salva.
            {config.last_test_at && (
              <>
                {' '}
                Último teste: {formatDate(config.last_test_at)}{' '}
                <Badge variant={config.last_test_ok ? 'secondary' : 'destructive'} className="ml-1">
                  {config.last_test_ok ? 'ok' : 'falhou'}
                </Badge>
              </>
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {config.last_test_ok === false && config.last_test_error && (
            <p className="text-xs text-destructive break-all">{config.last_test_error}</p>
          )}
          <div className="flex gap-2">
            <Input type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="seu@email.com" />
            <Button variant="outline" onClick={handleTest} disabled={testing || unsaved || !config.has_api_key}>
              {testing ? <Loader className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
              Enviar
            </Button>
          </div>
          {unsaved && <p className="text-xs text-muted-foreground">Salve as alterações antes de testar.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Como configurar</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="list-decimal pl-5 space-y-3 text-sm">
            <li>
              Crie uma conta no <b>Resend</b> e, em <i>Domains</i>, adicione <code>vitrineturbo.com</code>. Cadastre no DNS os
              registros que ele mostrar e espere aparecer <i>Verified</i>.
            </li>
            <li>
              Em <i>API Keys</i>, crie uma chave com <b>Full access</b> (assim esta tela consegue conferir o domínio) e cole
              acima, com o remetente, por exemplo <code>nao-responda@vitrineturbo.com</code>. Salve e mande um teste.
            </li>
            <li>
              Publique no Supabase a migração <code>email_provider_config</code> e as funções <code>email-admin</code> e{' '}
              <code>send-auth-email</code> (esta com <code>--no-verify-jwt</code>).
            </li>
            <li>
              No painel do Supabase: <b>Authentication → Hooks → Send Email Hook</b>, tipo <b>HTTPS</b>, com esta URL:
              <div className="mt-1.5 flex gap-2">
                <Input readOnly value={state.hook_url} className="font-mono text-xs" />
                <Button
                  variant="outline"
                  size="icon"
                  className="shrink-0"
                  onClick={() => {
                    navigator.clipboard.writeText(state.hook_url);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </Button>
              </div>
              <span className="block mt-1.5">
                Gere o segredo ali mesmo e salve como secret <code>SEND_EMAIL_HOOK_SECRET</code> das edge functions.
              </span>
            </li>
            <li>Ative o envio acima. A partir daí todo e-mail de acesso sai pelo Resend.</li>
          </ol>
        </CardContent>
      </Card>
    </div>
  );
}
