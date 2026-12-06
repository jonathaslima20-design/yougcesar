import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Loader, MailX, ShieldOff } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { emailApi, type ContactHistory } from '@/lib/emailMarketingAdmin';
import {
  EXIT_REASONS, PLAN_STATUS_LABEL, SKIP_REASONS, STATUS_LABEL, SUPPRESSION_LABEL, TOPIC_LABEL, errorMessage, formatDate,
} from './emailUi';

// Tudo o que um lojista recebeu, abriu e clicou, bloqueios, preferências e automações.
export default function EmailHistory({ email, userId }: { email?: string; userId?: string }) {
  const [data, setData] = useState<ContactHistory | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      setData(await emailApi.contactHistory(userId ? { user_id: userId } : { email }));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [email, userId]);

  const toggleBlock = async () => {
    if (!data?.email) return;
    setBusy(true);
    try {
      if (data.suppression) {
        if (!window.confirm(`Voltar a enviar e-mails de marketing para ${data.email}?`)) return;
        await emailApi.removeSuppression(data.email);
        toast.success('Bloqueio removido');
      } else {
        if (!window.confirm(`Parar de enviar e-mails de marketing para ${data.email}? Avisos de cobrança continuam.`)) return;
        await emailApi.addSuppression(data.email);
        toast.success('E-mail bloqueado para marketing');
      }
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <div className="py-10 flex justify-center"><Loader className="h-5 w-5 animate-spin text-muted-foreground" /></div>;
  if (error || !data) return <p className="text-sm text-destructive py-4">{error || 'Não foi possível carregar.'}</p>;

  const sent = data.messages.filter((m) => !['skipped', 'queued', 'failed'].includes(m.status));
  const opened = sent.filter((m) => m.opened_at || m.clicked_at).length;
  const clicked = sent.filter((m) => m.clicked_at).length;
  const source = (m: ContactHistory['messages'][number]) =>
    m.category === 'test'
      ? 'Teste'
      : m.campaign_id
        ? `Campanha: ${data.names.campaigns[m.campaign_id] || 'removida'}`
        : data.names.automations[m.automation_key || ''] || m.automation_key || '—';

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-3">
        <div className="rounded-lg border p-3 text-sm space-y-1">
          <p className="text-xs text-muted-foreground">Lojista</p>
          <p className="font-medium">{data.user?.name || 'Sem conta'}</p>
          <p className="text-muted-foreground break-all">{data.email}</p>
          {data.user && <p className="text-xs text-muted-foreground">{PLAN_STATUS_LABEL[data.user.plan_status || ''] || data.user.plan_status} · desde {formatDate(data.user.created_at)}</p>}
        </div>
        <div className="rounded-lg border p-3 text-sm space-y-1">
          <p className="text-xs text-muted-foreground">Marketing</p>
          {data.suppression ? (
            <p className="flex items-center gap-1.5 text-amber-600">
              <MailX className="h-4 w-4" />
              {SUPPRESSION_LABEL[data.suppression.reason]} em {formatDate(data.suppression.created_at)}
            </p>
          ) : (
            <p className="text-green-600">Recebe e-mails de marketing</p>
          )}
          {data.preferences && (
            <p className="text-xs text-muted-foreground">
              {(['novidades', 'dicas', 'ofertas'] as const).map((t) => `${TOPIC_LABEL[t]}: ${data.preferences![t] ? 'sim' : 'não'}`).join(' · ')}
            </p>
          )}
          <Button variant="outline" size="sm" className="mt-1" onClick={toggleBlock} disabled={busy}>
            <ShieldOff className="h-3.5 w-3.5 mr-1.5" />
            {data.suppression ? 'Remover bloqueio' : 'Bloquear marketing'}
          </Button>
        </div>
        <div className="rounded-lg border p-3 text-sm space-y-1">
          <p className="text-xs text-muted-foreground">Últimos 200 e-mails</p>
          <p><span className="font-medium">{sent.length}</span> enviados · <span className="font-medium">{opened}</span> abertos · <span className="font-medium">{clicked}</span> clicados</p>
          <p className="text-xs text-muted-foreground">{data.messages.length - sent.length} pulados ou não enviados</p>
        </div>
      </div>

      {data.enrollments.length > 0 && (
        <div>
          <p className="text-sm font-medium mb-2">Automações</p>
          <div className="flex flex-wrap gap-2">
            {data.enrollments.map((e) => (
              <Badge key={e.id} variant={e.status === 'active' ? 'default' : 'outline'} className="font-normal">
                {data.names.automations[e.automation_key] || e.automation_key}
                {' · '}
                {e.status === 'active'
                  ? `próximo e-mail ${e.next_position} em ${formatDate(e.next_due_at)}`
                  : e.status === 'completed'
                    ? 'concluiu'
                    : `saiu: ${EXIT_REASONS[e.exit_reason || ''] || e.exit_reason}`}
                {e.is_control ? ' · grupo de controle' : ''}
              </Badge>
            ))}
          </div>
        </div>
      )}

      {data.messages.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum e-mail registrado.</p>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Quando</TableHead>
                <TableHead>Assunto</TableHead>
                <TableHead>Situação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.messages.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="whitespace-nowrap text-sm">{formatDate(m.sent_at || m.created_at)}</TableCell>
                  <TableCell className="text-sm">
                    <p className="line-clamp-1">{m.subject}</p>
                    <p className="text-xs text-muted-foreground">{source(m)}{m.variant ? ` · variante ${m.variant.toUpperCase()}` : ''}</p>
                  </TableCell>
                  <TableCell className="text-sm whitespace-nowrap">
                    {STATUS_LABEL[m.status] || m.status}
                    {m.skip_reason && <span className="text-muted-foreground"> · {SKIP_REASONS[m.skip_reason] || m.skip_reason.replace(/_/g, ' ')}</span>}
                    {m.clicked_at ? <span className="text-green-600"> · clicou</span> : m.opened_at ? <span className="text-muted-foreground"> · abriu</span> : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
