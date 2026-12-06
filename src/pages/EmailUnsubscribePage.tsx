import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Loader, MailX, MailCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { callUnsubscribe, type UnsubscribeState } from '@/lib/emailMarketingAdmin';

type Prefs = NonNullable<UnsubscribeState['preferences']>;

const TOPICS: { key: keyof Prefs; label: string; hint: string }[] = [
  { key: 'dicas', label: 'Dicas', hint: 'Como vender mais e aproveitar o painel' },
  { key: 'novidades', label: 'Novidades', hint: 'Lançamentos, conquistas da sua loja e resumo do mês' },
  { key: 'ofertas', label: 'Ofertas', hint: 'Descontos e promoções' },
];

// Página aberta pelo link "Não quero mais receber estes e-mails". Não
// descadastra ao abrir (antivírus e pré-visualizações abrem links sozinhos):
// a pessoa confirma com um clique, ou escolhe só os tipos que quer receber.
export default function EmailUnsubscribePage() {
  const [params] = useSearchParams();
  const token = params.get('t') || '';
  const [state, setState] = useState<'loading' | 'ready' | 'done' | 'resubscribed' | 'saved' | 'error'>('loading');
  const [email, setEmail] = useState('');
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) {
      setState('error');
      setError('Link inválido.');
      return;
    }
    callUnsubscribe(token, 'status')
      .then((result) => {
        setEmail(result.email);
        setPrefs(result.preferences);
        setState(result.subscribed ? 'ready' : 'done');
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Link inválido.');
        setState('error');
      });
  }, [token]);

  const act = async (action: 'unsubscribe' | 'resubscribe') => {
    setBusy(true);
    try {
      const result = await callUnsubscribe(token, action);
      setEmail(result.email);
      setPrefs(result.preferences);
      setState(action === 'unsubscribe' ? 'done' : 'resubscribed');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível concluir.');
      setState('error');
    } finally {
      setBusy(false);
    }
  };

  const savePrefs = async () => {
    if (!prefs) return;
    setBusy(true);
    try {
      const result = await callUnsubscribe(token, 'setPreferences', prefs);
      setPrefs(result.preferences);
      setState('saved');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar.');
      setState('error');
    } finally {
      setBusy(false);
    }
  };

  const preferenceList = prefs && (
    <div className="space-y-3 rounded-lg border p-3 text-left">
      <p className="text-sm font-medium">Ou escolha o que quer receber</p>
      {TOPICS.map((t) => (
        <div key={t.key} className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm">{t.label}</p>
            <p className="text-xs text-muted-foreground">{t.hint}</p>
          </div>
          <Switch checked={prefs[t.key]} onCheckedChange={(v) => setPrefs({ ...prefs, [t.key]: v })} aria-label={t.label} />
        </div>
      ))}
      <Button variant="outline" className="w-full" onClick={savePrefs} disabled={busy}>
        Salvar minhas escolhas
      </Button>
    </div>
  );

  return (
    <div className="min-h-screen flex items-center justify-center bg-muted/30 p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          {state === 'done' ? (
            <MailX className="h-10 w-10 mx-auto text-muted-foreground" />
          ) : (
            <MailCheck className="h-10 w-10 mx-auto text-muted-foreground" />
          )}
          <CardTitle className="text-xl mt-2">
            {state === 'done' && 'Pronto, você foi descadastrado'}
            {state === 'resubscribed' && 'Você voltou a receber nossos e-mails'}
            {state === 'saved' && 'Preferências salvas'}
            {(state === 'ready' || state === 'loading') && 'Parar de receber e-mails do VitrineTurbo?'}
            {state === 'error' && 'Não foi possível abrir este link'}
          </CardTitle>
          {email && state !== 'error' && <CardDescription>{email}</CardDescription>}
        </CardHeader>
        <CardContent className="space-y-4 text-center">
          {state === 'loading' && <Loader className="h-5 w-5 animate-spin mx-auto text-muted-foreground" />}

          {state === 'ready' && (
            <>
              <p className="text-sm text-muted-foreground">
                Você deixa de receber dicas, novidades e ofertas. Avisos sobre a sua assinatura, como vencimento e cobrança, continuam chegando.
              </p>
              <Button className="w-full" onClick={() => act('unsubscribe')} disabled={busy}>
                {busy && <Loader className="mr-2 h-4 w-4 animate-spin" />}
                Não quero receber nenhum
              </Button>
              {preferenceList}
            </>
          )}

          {state === 'done' && (
            <>
              <p className="text-sm text-muted-foreground">
                Você não vai mais receber dicas, novidades e ofertas. Avisos sobre a sua assinatura continuam chegando.
              </p>
              <Button variant="outline" className="w-full" onClick={() => act('resubscribe')} disabled={busy}>
                {busy && <Loader className="mr-2 h-4 w-4 animate-spin" />}
                Foi sem querer, quero continuar recebendo
              </Button>
            </>
          )}

          {state === 'resubscribed' && (
            <>
              <p className="text-sm text-muted-foreground">Obrigado! Você pode mudar isso quando quiser no seu painel, em Conta.</p>
              {preferenceList}
            </>
          )}

          {state === 'saved' && (
            <p className="text-sm text-muted-foreground">Pronto. Você pode mudar isso quando quiser no seu painel, em Conta.</p>
          )}

          {state === 'error' && <p className="text-sm text-destructive">{error}</p>}

          <Link to="/" className="text-sm text-primary hover:underline inline-block">Ir para o VitrineTurbo</Link>
        </CardContent>
      </Card>
    </div>
  );
}
