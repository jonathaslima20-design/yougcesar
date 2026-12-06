import type { ButtonTarget, CampaignStatus, EmailOffer, Topic } from '@/lib/emailMarketingAdmin';

export const BUTTON_TARGETS: { value: Exclude<ButtonTarget, 'nenhum'>; label: string }[] = [
  { value: 'painel', label: 'Painel do lojista' },
  { value: 'planos', label: 'Escolha de plano (aplica a oferta do e-mail)' },
  { value: 'assinatura', label: 'Minha assinatura (renovar / pagar)' },
  { value: 'loja', label: 'Vitrine do lojista' },
  { value: 'url', label: 'Outro endereço (link próprio)' },
];

export const TOPICS: { value: Topic; label: string; hint: string }[] = [
  { value: 'novidades', label: 'Novidades', hint: 'lançamentos, marcos e resumo do mês' },
  { value: 'dicas', label: 'Dicas', hint: 'como vender mais e usar o painel' },
  { value: 'ofertas', label: 'Ofertas', hint: 'descontos e promoções' },
];

export const TOPIC_LABEL: Record<Topic, string> = { novidades: 'Novidades', dicas: 'Dicas', ofertas: 'Ofertas' };

export const SKIP_REASONS: Record<string, string> = {
  atrasado: 'atrasado demais',
  sem_email: 'sem e-mail',
  sem_oferta: 'sem oferta escolhida',
  indicado: 'lojista indicado (já tem desconto de indicação)',
  oferta_inativa: 'oferta desativada',
  oferta_encerrada: 'oferta encerrada',
  oferta_nao_comecou: 'oferta ainda não começou',
  oferta_expirada: 'prazo da oferta acabou',
  oferta_ja_usada_ou_expirada: 'oferta já expirou para ele',
  oferta_sem_desconto: 'oferta sem desconto',
  oferta_sem_prazo: 'oferta sem prazo',
  bloqueado_unsubscribe: 'descadastrado',
  bloqueado_manual: 'bloqueado pelo admin',
  bloqueado_bounce: 'e-mail devolvido',
  bloqueado_complaint: 'marcou como spam',
  preferencia_novidades: 'desligou Novidades',
  preferencia_dicas: 'desligou Dicas',
  preferencia_ofertas: 'desligou Ofertas',
  grupo_controle: 'grupo de controle',
  sem_movimento: 'loja sem movimento no mês',
  resumo_indisponivel: 'resumo indisponível',
  cancelada: 'campanha cancelada',
  conta_indisponivel: 'conta bloqueada ou removida',
  duplicado: 'já enviado',
};

export const STATUS_LABEL: Record<string, string> = {
  queued: 'na fila',
  sent: 'enviado',
  delivered: 'entregue',
  skipped: 'pulado',
  failed: 'falhou',
  bounced: 'devolvido',
  complained: 'spam',
};

export const CAMPAIGN_STATUS: Record<CampaignStatus, { label: string; tone: 'default' | 'secondary' | 'outline' | 'destructive' }> = {
  draft: { label: 'Rascunho', tone: 'outline' },
  scheduled: { label: 'Agendada', tone: 'secondary' },
  sending: { label: 'Enviando', tone: 'default' },
  paused: { label: 'Pausada', tone: 'outline' },
  sent: { label: 'Enviada', tone: 'secondary' },
  canceled: { label: 'Cancelada', tone: 'destructive' },
};

export const EXIT_REASONS: Record<string, string> = {
  assinou: 'assinou',
  renovou: 'renovou',
  pago: 'pagou',
  reativou: 'reativou',
  entrou: 'entrou no painel',
  plano_inativo: 'plano inativo',
  bloqueado: 'conta bloqueada',
  conta_removida: 'conta removida',
};

export const SUPPRESSION_LABEL: Record<string, string> = {
  unsubscribe: 'Descadastro',
  bounce: 'Devolução',
  complaint: 'Spam',
  manual: 'Bloqueio manual',
};

export const PLAN_STATUS_LABEL: Record<string, string> = {
  active: 'Ativo',
  inactive: 'Sem plano',
  expired: 'Expirado',
  free: 'Gratuito',
};

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  return new Date(value).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
}

export function pct(part: number, total: number): string {
  if (!total) return '—';
  return `${Math.round((part / total) * 1000) / 10}%`.replace('.', ',');
}

export function money(cents: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format((cents || 0) / 100);
}

export function offerLabel(offer: EmailOffer): string {
  const value = Number(offer.desconto_percentual) > 0
    ? `${Number(offer.desconto_percentual)}%`
    : Number(offer.desconto_valor_fixo) > 0
      ? `R$ ${Number(offer.desconto_valor_fixo).toFixed(2).replace('.', ',')}`
      : offer.cupom_id ? 'cupom' : 'sem desconto';
  const kind = offer.contador_modo === 'apos_cadastro' ? ' · Desconto de Boas-vindas' : '';
  const off = offer.is_active ? '' : ' · desativada';
  return `${offer.titulo || 'Sem título'} (${value})${kind}${off}`;
}

export function errorMessage(error: unknown, fallback = 'Algo deu errado'): string {
  return error instanceof Error ? error.message : fallback;
}

// Converte "2026-12-07T14:30" (horário de São Paulo, do campo datetime-local) para ISO.
export function spLocalToIso(value: string): string | null {
  if (!value) return null;
  const [date, time] = value.split('T');
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = (time || '00:00').split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh + 3, mm)).toISOString();
}

export function isoToSpLocal(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(new Date(iso).getTime() - 3 * 3_600_000);
  return d.toISOString().slice(0, 16);
}
