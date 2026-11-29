import { useCallback, useEffect, useMemo, useState } from 'react';
import { subDays } from 'date-fns';
import { ExternalLink, Loader2, MessageCircle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/lib/supabase';
import { generateWhatsAppUrl } from '@/lib/utils';
import { SETUP_WIZARD_STEP } from '@/lib/storeSetup';

type Period = '7' | '30' | '90';

interface FunnelCounts {
  signups: number;
  ready: number;
  planSelected: number;
  paid: number;
}

interface DraftStore {
  id: string;
  name: string | null;
  owner_name: string | null;
  email: string;
  slug: string | null;
  whatsapp: string | null;
  country_code: string | null;
  created_at: string;
  storefront_ready_at?: string | null;
  onboarding_completed_steps: string[] | null;
  utm_source: string | null;
  products: number;
}

const PERIOD_LABEL: Record<Period, string> = { '7': 'Últimos 7 dias', '30': 'Últimos 30 dias', '90': 'Últimos 90 dias' };

function isReady(store: Pick<DraftStore, 'storefront_ready_at' | 'onboarding_completed_steps'>) {
  return !!store.storefront_ready_at || (store.onboarding_completed_steps || []).includes(SETUP_WIZARD_STEP);
}

function daysAgo(iso: string) {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days === 0) return 'hoje';
  if (days === 1) return 'ontem';
  return `há ${days} dias`;
}

/**
 * Admin › Lojas em rascunho: the signup funnel of "monte antes, pague para
 * publicar" (signup → vitrine pronta → plano escolhido → plano ativo) and the
 * stores that built their vitrine but haven't subscribed, with a WhatsApp
 * shortcut for a personal follow-up.
 */
export default function DraftStoresPage() {
  const [period, setPeriod] = useState<Period>('30');
  const [loading, setLoading] = useState(true);
  const [funnel, setFunnel] = useState<FunnelCounts | null>(null);
  const [stores, setStores] = useState<DraftStore[]>([]);
  const [onlyReady, setOnlyReady] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const since = subDays(new Date(), Number(period)).toISOString();

      // storefront_ready_at only exists once migration 20261129100000 is applied;
      // without it, "vitrine pronta" falls back to the wizard step marker.
      let signups: Array<{ id: string; plan_status: string; storefront_ready_at?: string | null; onboarding_completed_steps: string[] | null }> = [];
      const withReady = await supabase
        .from('users')
        .select('id, plan_status, storefront_ready_at, onboarding_completed_steps')
        .eq('role', 'corretor')
        .gte('created_at', since)
        .limit(5000);
      if (withReady.error) {
        const fallback = await supabase
          .from('users')
          .select('id, plan_status, onboarding_completed_steps')
          .eq('role', 'corretor')
          .gte('created_at', since)
          .limit(5000);
        if (fallback.error) throw fallback.error;
        signups = fallback.data || [];
      } else {
        signups = withReady.data || [];
      }

      const signupIds = new Set(signups.map((u) => u.id));
      const { data: selections } = await supabase
        .from('user_activity_logs')
        .select('user_id')
        .eq('action', 'subscription.plan_selected')
        .gte('created_at', since)
        .limit(10000);
      const selectedIds = new Set((selections || []).map((s) => s.user_id).filter((id) => signupIds.has(id)));

      setFunnel({
        signups: signups.length,
        ready: signups.filter(isReady).length,
        planSelected: selectedIds.size,
        paid: signups.filter((u) => u.plan_status === 'active').length,
      });

      // Draft stores (never paid), newest first.
      const draftColumns = 'id, name, owner_name, email, slug, whatsapp, country_code, created_at, onboarding_completed_steps, utm_source';
      let drafts: { data: Record<string, unknown>[] | null; error: unknown } = await supabase
        .from('users')
        .select(`${draftColumns}, storefront_ready_at`)
        .eq('role', 'corretor')
        .eq('plan_status', 'inactive')
        .order('created_at', { ascending: false })
        .limit(200);
      if (drafts.error) {
        drafts = await supabase
          .from('users')
          .select(draftColumns)
          .eq('role', 'corretor')
          .eq('plan_status', 'inactive')
          .order('created_at', { ascending: false })
          .limit(200);
      }
      if (drafts.error) throw drafts.error;
      const rows = (drafts.data || []) as unknown as Omit<DraftStore, 'products'>[];

      const counts = new Map<string, number>();
      if (rows.length > 0) {
        const { data: products } = await supabase
          .from('products')
          .select('user_id')
          .in('user_id', rows.map((r) => r.id))
          .limit(10000);
        for (const p of products || []) counts.set(p.user_id, (counts.get(p.user_id) || 0) + 1);
      }
      setStores(rows.map((r) => ({ ...r, products: counts.get(r.id) || 0 })));
    } catch (err) {
      console.error('Draft stores load failed:', err);
      setError('Não foi possível carregar os dados. Tente atualizar.');
    } finally {
      setLoading(false);
    }
  }, [period]);

  useEffect(() => {
    load();
  }, [load]);

  const visibleStores = useMemo(() => (onlyReady ? stores.filter(isReady) : stores), [stores, onlyReady]);

  const steps = funnel
    ? [
        { label: 'Cadastros', value: funnel.signups, hint: 'Contas de lojista criadas' },
        { label: 'Vitrine pronta', value: funnel.ready, hint: 'Concluíram o assistente' },
        { label: 'Escolheram um plano', value: funnel.planSelected, hint: 'Clicaram em assinar' },
        { label: 'Plano ativo', value: funnel.paid, hint: 'Pagaram' },
      ]
    : [];

  return (
    <div className="w-full space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="page-title text-2xl md:text-3xl">Lojas em rascunho</h1>
          <p className="text-sm text-muted-foreground">
            Quem se cadastrou, montou a vitrine e ainda não assinou. Uma mensagem sua para quem já montou a loja converte muito.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={period} onValueChange={(v) => setPeriod(v as Period)}>
            <SelectTrigger className="w-[180px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(PERIOD_LABEL) as Period[]).map((p) => (
                <SelectItem key={p} value={p}>
                  {PERIOD_LABEL[p]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" size="icon" onClick={load} disabled={loading} aria-label="Atualizar">
            <RefreshCw className={loading ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
          </Button>
        </div>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Funil do cadastro · {PERIOD_LABEL[period].toLowerCase()}</CardTitle>
          <CardDescription>Cada etapa conta só quem se cadastrou no período.</CardDescription>
        </CardHeader>
        <CardContent>
          {loading && !funnel ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {steps.map((s, i) => {
                const prev = i === 0 ? null : steps[i - 1].value;
                const rate = prev ? Math.round((s.value / prev) * 100) : null;
                const width = steps[0].value ? Math.max(4, Math.round((s.value / steps[0].value) * 100)) : 0;
                return (
                  <div key={s.label} className="rounded-xl border p-4">
                    <p className="font-mono text-[11px] uppercase text-muted-foreground">{s.label}</p>
                    <p className="mt-1 text-3xl font-semibold tabular-nums">{s.value}</p>
                    <div className="mt-3 h-1.5 rounded-full bg-muted">
                      <div className="h-1.5 rounded-full bg-foreground" style={{ width: `${width}%` }} />
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {rate === null ? s.hint : `${rate}% da etapa anterior · ${s.hint.toLowerCase()}`}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4 space-y-0">
          <div>
            <CardTitle className="text-base">Para abordar</CardTitle>
            <CardDescription>{visibleStores.length} loja(s) em rascunho, mais recentes primeiro.</CardDescription>
          </div>
          <div className="flex gap-1 rounded-full border p-1 text-xs">
            <button type="button" onClick={() => setOnlyReady(true)} className={onlyReady ? 'rounded-full bg-foreground px-3 py-1 text-background' : 'px-3 py-1 text-muted-foreground'}>
              Vitrine pronta
            </button>
            <button type="button" onClick={() => setOnlyReady(false)} className={!onlyReady ? 'rounded-full bg-foreground px-3 py-1 text-background' : 'px-3 py-1 text-muted-foreground'}>
              Todas
            </button>
          </div>
        </CardHeader>
        <CardContent className="space-y-2">
          {visibleStores.length === 0 && !loading && (
            <p className="py-8 text-center text-sm text-muted-foreground">Nenhuma loja em rascunho nesse filtro.</p>
          )}
          {visibleStores.map((store) => {
            const firstName = (store.owner_name || store.name || '').trim().split(/\s+/)[0];
            const message = `Oi${firstName ? `, ${firstName}` : ''}! Aqui é do VitrineTurbo. Vi que você montou a ${store.name || 'sua loja'} com a gente. Posso te ajudar a colocar ela no ar?`;
            const waUrl = store.whatsapp ? generateWhatsAppUrl(store.whatsapp, message, store.country_code || '55') : null;
            return (
              <div key={store.id} className="flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate font-semibold">{store.name || 'Sem nome'}</p>
                    {isReady(store) ? <Badge>Vitrine pronta</Badge> : <Badge variant="outline">Não concluiu o assistente</Badge>}
                    {store.utm_source && <Badge variant="secondary">{store.utm_source}</Badge>}
                  </div>
                  <p className="truncate text-sm text-muted-foreground">
                    {store.email} · cadastro {daysAgo(store.created_at)} · {store.products} produto(s)
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  {store.slug && (
                    <Button variant="outline" size="sm" asChild>
                      <a href={`/${store.slug}`} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="mr-1.5 h-3.5 w-3.5" /> Vitrine
                      </a>
                    </Button>
                  )}
                  {waUrl && waUrl !== '#' && (
                    <Button size="sm" asChild>
                      <a href={waUrl} target="_blank" rel="noopener noreferrer">
                        <MessageCircle className="mr-1.5 h-3.5 w-3.5" /> WhatsApp
                      </a>
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
