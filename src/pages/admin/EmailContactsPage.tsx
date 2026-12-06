import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Contact, Loader, Plus, Search } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { emailApi, type MerchantResult, type Suppression } from '@/lib/emailMarketingAdmin';
import MerchantSearch from '@/components/admin/email/MerchantSearch';
import EmailHistory from '@/components/admin/email/EmailHistory';
import { SUPPRESSION_LABEL, errorMessage, formatDate } from '@/components/admin/email/emailUi';

export default function EmailContactsPage() {
  const [merchant, setMerchant] = useState<MerchantResult | null>(null);
  const [email, setEmail] = useState<string | null>(null);

  return (
    <div className="container mx-auto p-4 md:p-6 max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Contact className="h-6 w-6" />
          Contatos
        </h1>
        <p className="text-muted-foreground text-sm mt-1">Histórico de e-mails de cada lojista, preferências e a lista de quem não recebe marketing.</p>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Buscar lojista</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <MerchantSearch
            value={merchant}
            onChange={(m) => {
              setMerchant(m);
              setEmail(null);
            }}
          />
          {(merchant || email) && <EmailHistory key={merchant?.id || email} userId={merchant?.id} email={merchant ? undefined : email || undefined} />}
        </CardContent>
      </Card>

      <SuppressionList
        onOpen={(e) => {
          setMerchant(null);
          setEmail(e);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />
    </div>
  );
}

function SuppressionList({ onOpen }: { onOpen: (email: string) => void }) {
  const [reason, setReason] = useState('all');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Suppression[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [newEmail, setNewEmail] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const result = await emailApi.suppressions({ reason: reason === 'all' ? undefined : reason, q: q.trim() || undefined });
      setRows(result.suppressions);
      setCounts(result.counts);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  useEffect(() => {
    const timer = setTimeout(load, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reason, q]);

  const add = async () => {
    const value = newEmail.trim().toLowerCase();
    if (!value) return;
    setBusy(true);
    try {
      await emailApi.addSuppression(value);
      toast.success('E-mail bloqueado para marketing');
      setNewEmail('');
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (row: Suppression) => {
    const warning = row.reason === 'complaint'
      ? `${row.email} marcou um e-mail como spam. Voltar a enviar pode prejudicar a entrega para todos. Remover mesmo assim?`
      : row.reason === 'bounce'
        ? `O e-mail ${row.email} foi devolvido (provavelmente não existe). Remover o bloqueio?`
        : `Voltar a enviar e-mails de marketing para ${row.email}?`;
    if (!window.confirm(warning)) return;
    try {
      await emailApi.removeSuppression(row.email);
      toast.success('Bloqueio removido');
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const total = Object.values(counts).reduce((a, b) => a + b, 0);

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Não recebem marketing</CardTitle>
        <CardDescription>
          {total} e-mails: {Object.entries(counts).map(([k, v]) => `${v} ${SUPPRESSION_LABEL[k]?.toLowerCase() || k}`).join(' · ') || 'nenhum'}. Avisos de cobrança continuam chegando.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" placeholder="Filtrar por e-mail" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <Select value={reason} onValueChange={setReason}>
            <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os motivos</SelectItem>
              {Object.entries(SUPPRESSION_LABEL).map(([k, label]) => <SelectItem key={k} value={k}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-wrap gap-2">
          <Input className="flex-1 min-w-[200px]" placeholder="Bloquear um e-mail manualmente" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
          <Button variant="outline" onClick={add} disabled={busy || !newEmail.trim()}><Plus className="mr-2 h-4 w-4" />Bloquear</Button>
        </div>

        {!rows ? (
          <div className="py-8 flex justify-center"><Loader className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum e-mail nesta lista.</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>E-mail</TableHead>
                  <TableHead>Motivo</TableHead>
                  <TableHead>Desde</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.email}>
                    <TableCell className="text-sm">
                      <button type="button" className="hover:underline text-left break-all" onClick={() => onOpen(row.email)}>{row.email}</button>
                      {row.details && <span className="block text-xs text-muted-foreground">{row.details}</span>}
                    </TableCell>
                    <TableCell className="text-sm">{SUPPRESSION_LABEL[row.reason] || row.reason}</TableCell>
                    <TableCell className="text-sm whitespace-nowrap">{formatDate(row.created_at)}</TableCell>
                    <TableCell className="text-right">
                      <Button size="sm" variant="ghost" onClick={() => remove(row)}>Remover</Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
