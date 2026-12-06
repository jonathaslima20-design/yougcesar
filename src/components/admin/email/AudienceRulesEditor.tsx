import { useEffect, useState } from 'react';
import { Loader, Plus, Trash2, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  emailApi, type AudienceCondition, type AudienceCount, type AudienceRules, type Topic,
} from '@/lib/emailMarketingAdmin';
import { PLAN_STATUS_LABEL, errorMessage } from './emailUi';

type Kind = 'list' | 'number' | 'bool' | 'text' | 'onboarding' | 'campaign' | 'emails';

interface FieldDef {
  field: string;
  label: string;
  kind: Kind;
  options?: { value: string; label: string }[];
  unit?: string;
}

const ONBOARDING_STEPS = [
  { value: 'profile', label: 'Perfil' },
  { value: 'setup_wizard', label: 'Assistente de configuração' },
  { value: 'first_product', label: 'Primeiro produto' },
  { value: 'categories', label: 'Categorias' },
  { value: 'view_storefront', label: 'Viu a vitrine' },
  { value: 'share', label: 'Compartilhou a loja' },
  { value: 'instagram_bio', label: 'Link na bio do Instagram' },
  { value: 'delivery', label: 'Entrega' },
  { value: 'online_payment', label: 'Pagamento online' },
  { value: 'first_order', label: 'Primeiro pedido' },
  { value: 'upgrade', label: 'Assinou' },
];

const FIELDS: FieldDef[] = [
  { field: 'plan_status', label: 'Status do plano', kind: 'list', options: Object.entries(PLAN_STATUS_LABEL).map(([value, label]) => ({ value, label })) },
  { field: 'dias_cadastro', label: 'Dias desde o cadastro', kind: 'number', unit: 'dias' },
  { field: 'qtd_produtos', label: 'Número de produtos', kind: 'number', unit: 'produtos' },
  { field: 'dias_ate_vencimento', label: 'Dias até vencer a assinatura', kind: 'number', unit: 'dias' },
  { field: 'dias_sem_entrar', label: 'Dias sem entrar no painel', kind: 'number', unit: 'dias' },
  { field: 'billing_cycle', label: 'Ciclo de cobrança', kind: 'list', options: [
    { value: 'monthly', label: 'Mensal' }, { value: 'quarterly', label: 'Trimestral' },
    { value: 'semiannually', label: 'Semestral' }, { value: 'annually', label: 'Anual' },
  ] },
  { field: 'origem', label: 'Origem do cadastro', kind: 'list', options: [
    { value: 'google', label: 'Google' }, { value: 'meta', label: 'Meta (Facebook/Instagram)' },
    { value: 'indicacao', label: 'Indicação' }, { value: 'parceiro', label: 'Parceiro' }, { value: 'organico', label: 'Orgânico / direto' },
  ] },
  { field: 'utm_source', label: 'UTM de origem', kind: 'text' },
  { field: 'utm_campaign', label: 'UTM de campanha', kind: 'text' },
  { field: 'niche_type', label: 'Nicho da loja', kind: 'list', options: [{ value: 'diversos', label: 'Diversos' }] },
  { field: 'onboarding', label: 'Passo do onboarding', kind: 'onboarding' },
  { field: 'vitrine_pronta', label: 'Vitrine pronta', kind: 'bool' },
  { field: 'boas_vindas_usado', label: 'Usou o Desconto de Boas-vindas', kind: 'bool' },
  { field: 'indicado', label: 'Veio por indicação', kind: 'bool' },
  { field: 'gerenciado_parceiro', label: 'Gerenciado por parceiro', kind: 'bool' },
  { field: 'campanha', label: 'Campanha anterior', kind: 'campaign' },
  { field: 'idioma', label: 'Idioma', kind: 'list', options: [
    { value: 'pt', label: 'Português' }, { value: 'es', label: 'Espanhol' }, { value: 'en', label: 'Inglês' },
  ] },
  { field: 'emails', label: 'E-mails específicos', kind: 'emails' },
];

const BY_FIELD = Object.fromEntries(FIELDS.map((f) => [f.field, f]));

function defaultCondition(field: string): AudienceCondition {
  const def = BY_FIELD[field];
  switch (def.kind) {
    case 'list': return { field, op: 'in', value: [] };
    case 'emails': return { field, op: 'in', value: [] };
    case 'number': return { field, op: 'gte', value: 0 };
    case 'bool': return { field, op: 'is', value: true };
    case 'text': return { field, op: 'contains', value: '' };
    case 'onboarding': return { field, op: 'faltando', value: 'first_product' };
    case 'campaign': return { field, op: 'clicou', value: '' };
  }
}

function isComplete(c: AudienceCondition): boolean {
  const def = BY_FIELD[c.field];
  if (!def) return false;
  if (def.kind === 'list' || def.kind === 'emails') return Array.isArray(c.value) && c.value.length > 0;
  if (def.kind === 'number') return c.value !== '' && Number.isFinite(Number(c.value)) && (c.op !== 'between' || Number.isFinite(Number(c.value2)));
  if (def.kind === 'text' || def.kind === 'campaign') return !!String(c.value || '').trim();
  return true;
}

interface Props {
  value: AudienceRules;
  onChange: (rules: AudienceRules) => void;
  campaigns: { id: string; name: string }[];
  topic?: Topic | null;
  onCount?: (count: AudienceCount | null) => void;
}

export default function AudienceRulesEditor({ value, onChange, campaigns, topic, onCount }: Props) {
  const [count, setCount] = useState<AudienceCount | null>(null);
  const [counting, setCounting] = useState(false);
  const [countError, setCountError] = useState<string | null>(null);
  const [showSample, setShowSample] = useState(false);

  const complete: AudienceRules = { match: value.match, conditions: value.conditions.filter(isComplete) };
  const key = JSON.stringify(complete) + (topic || '');

  useEffect(() => {
    let cancelled = false;
    setCounting(true);
    const timer = setTimeout(async () => {
      try {
        const result = await emailApi.countAudience(complete, topic);
        if (cancelled) return;
        setCount(result);
        setCountError(null);
        onCount?.(result);
      } catch (error) {
        if (cancelled) return;
        setCountError(errorMessage(error));
        onCount?.(null);
      } finally {
        if (!cancelled) setCounting(false);
      }
    }, 600);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const update = (index: number, patch: Partial<AudienceCondition>) =>
    onChange({ ...value, conditions: value.conditions.map((c, i) => (i === index ? { ...c, ...patch } : c)) });
  const remove = (index: number) => onChange({ ...value, conditions: value.conditions.filter((_, i) => i !== index) });

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm flex-wrap">
        <span>Lojistas que atendem a</span>
        <Select value={value.match} onValueChange={(v) => onChange({ ...value, match: v as 'all' | 'any' })}>
          <SelectTrigger className="w-auto h-8"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">todas as condições</SelectItem>
            <SelectItem value="any">qualquer uma das condições</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {value.conditions.length === 0 && (
        <p className="text-sm text-muted-foreground rounded-lg border border-dashed p-3">Sem condições: todos os lojistas ativos na plataforma (não bloqueados).</p>
      )}

      {value.conditions.map((c, index) => {
        const def = BY_FIELD[c.field];
        return (
          <div key={index} className="rounded-lg border p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium">{def?.label || c.field}</p>
              <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => remove(index)} aria-label="Remover condição">
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
            {def && <ConditionFields def={def} condition={c} onPatch={(patch) => update(index, patch)} campaigns={campaigns} />}
          </div>
        );
      })}

      <Select value="" onValueChange={(field) => onChange({ ...value, conditions: [...value.conditions, defaultCondition(field)] })}>
        <SelectTrigger className="w-auto h-9">
          <Plus className="h-4 w-4 mr-1.5" />
          <SelectValue placeholder="Adicionar condição" />
        </SelectTrigger>
        <SelectContent>
          {FIELDS.map((f) => <SelectItem key={f.field} value={f.field}>{f.label}</SelectItem>)}
        </SelectContent>
      </Select>

      <div className="rounded-lg bg-muted/40 p-3 text-sm space-y-1">
        <p className="flex items-center gap-2 font-medium">
          <Users className="h-4 w-4" />
          {counting ? <Loader className="h-4 w-4 animate-spin" /> : null}
          {count ? `${count.total} lojistas no público · ${count.sendable} recebem` : counting ? 'Contando…' : '—'}
        </p>
        {countError && <p className="text-xs text-destructive">{countError}</p>}
        {count && (count.excluded.descadastro + count.excluded.bloqueio + count.excluded.preferencia > 0) && (
          <p className="text-xs text-muted-foreground">
            Não recebem: {count.excluded.descadastro} descadastrados, {count.excluded.bloqueio} com e-mail devolvido ou spam
            {topic ? `, ${count.excluded.preferencia} desligaram esta categoria` : ''}.
          </p>
        )}
        {count && count.sample.length > 0 && (
          <button type="button" className="text-xs underline text-muted-foreground" onClick={() => setShowSample((s) => !s)}>
            {showSample ? 'Esconder exemplos' : 'Ver exemplos'}
          </button>
        )}
        {showSample && count && (
          <ul className="text-xs text-muted-foreground space-y-0.5 pt-1">
            {count.sample.map((s) => (
              <li key={s.id}>{s.name || 'Sem nome'} · {s.email} · {PLAN_STATUS_LABEL[s.plan_status || ''] || s.plan_status}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function ConditionFields({
  def,
  condition: c,
  onPatch,
  campaigns,
}: {
  def: FieldDef;
  condition: AudienceCondition;
  onPatch: (patch: Partial<AudienceCondition>) => void;
  campaigns: { id: string; name: string }[];
}) {
  switch (def.kind) {
    case 'list': {
      const selected = (c.value as string[]) || [];
      return (
        <div className="space-y-2">
          <Select value={c.op} onValueChange={(op) => onPatch({ op })}>
            <SelectTrigger className="w-auto h-8"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="in">é um destes</SelectItem>
              <SelectItem value="not_in">não é nenhum destes</SelectItem>
            </SelectContent>
          </Select>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {def.options!.map((o) => (
              <label key={o.value} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={selected.includes(o.value)}
                  onCheckedChange={(checked) =>
                    onPatch({ value: checked ? [...selected, o.value] : selected.filter((v) => v !== o.value) })
                  }
                />
                {o.label}
              </label>
            ))}
          </div>
        </div>
      );
    }
    case 'emails':
      return (
        <Textarea
          rows={3}
          placeholder="Um e-mail por linha ou separados por vírgula"
          defaultValue={((c.value as string[]) || []).join('\n')}
          onBlur={(e) => onPatch({ value: e.target.value.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean) })}
        />
      );
    case 'number':
      return (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Select value={c.op} onValueChange={(op) => onPatch({ op })}>
            <SelectTrigger className="w-auto h-8"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="gte">pelo menos</SelectItem>
              <SelectItem value="lte">no máximo</SelectItem>
              <SelectItem value="between">entre</SelectItem>
            </SelectContent>
          </Select>
          <Input type="number" className="w-24 h-8" value={String(c.value ?? '')} onChange={(e) => onPatch({ value: e.target.value === '' ? '' : Number(e.target.value) })} />
          {c.op === 'between' && (
            <>
              <span>e</span>
              <Input type="number" className="w-24 h-8" value={String(c.value2 ?? '')} onChange={(e) => onPatch({ value2: e.target.value === '' ? '' : Number(e.target.value) })} />
            </>
          )}
          <span className="text-muted-foreground">{def.unit}</span>
        </div>
      );
    case 'bool':
      return (
        <Select value={c.value ? 'true' : 'false'} onValueChange={(v) => onPatch({ value: v === 'true' })}>
          <SelectTrigger className="w-auto h-8"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="true">Sim</SelectItem>
            <SelectItem value="false">Não</SelectItem>
          </SelectContent>
        </Select>
      );
    case 'text':
      return (
        <div className="flex flex-wrap items-center gap-2">
          <Select value={c.op} onValueChange={(op) => onPatch({ op })}>
            <SelectTrigger className="w-auto h-8"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="contains">contém</SelectItem>
              <SelectItem value="eq">é exatamente</SelectItem>
            </SelectContent>
          </Select>
          <Input className="h-8 w-56" value={String(c.value ?? '')} onChange={(e) => onPatch({ value: e.target.value })} placeholder="ex.: google" />
        </div>
      );
    case 'onboarding':
      return (
        <div className="flex flex-wrap items-center gap-2">
          <Select value={c.op} onValueChange={(op) => onPatch({ op })}>
            <SelectTrigger className="w-auto h-8"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="faltando">ainda não fez</SelectItem>
              <SelectItem value="feito">já fez</SelectItem>
            </SelectContent>
          </Select>
          <Select value={String(c.value)} onValueChange={(v) => onPatch({ value: v })}>
            <SelectTrigger className="w-auto h-8"><SelectValue /></SelectTrigger>
            <SelectContent>
              {ONBOARDING_STEPS.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      );
    case 'campaign':
      return (
        <div className="flex flex-wrap items-center gap-2">
          <Select value={c.op} onValueChange={(op) => onPatch({ op })}>
            <SelectTrigger className="w-auto h-8"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="recebeu">recebeu</SelectItem>
              <SelectItem value="abriu">abriu</SelectItem>
              <SelectItem value="clicou">clicou</SelectItem>
              <SelectItem value="nao_recebeu">não recebeu</SelectItem>
              <SelectItem value="nao_abriu">recebeu e não abriu</SelectItem>
              <SelectItem value="nao_clicou">recebeu e não clicou</SelectItem>
            </SelectContent>
          </Select>
          <Select value={String(c.value || '')} onValueChange={(v) => onPatch({ value: v })}>
            <SelectTrigger className="w-auto min-w-[200px] h-8"><SelectValue placeholder="Escolha a campanha" /></SelectTrigger>
            <SelectContent>
              {campaigns.length === 0 && <SelectItem value="__none" disabled>Nenhuma campanha enviada ainda</SelectItem>}
              {campaigns.map((cp) => <SelectItem key={cp.id} value={cp.id}>{cp.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      );
  }
}
