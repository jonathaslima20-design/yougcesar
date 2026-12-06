import { useState } from 'react';
import { toast } from 'sonner';
import { Eye, Loader, Monitor, Send, Smartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { emailApi, type EmailContent, type Language, type MerchantResult } from '@/lib/emailMarketingAdmin';
import MerchantSearch from './MerchantSearch';
import { errorMessage } from './emailUi';

interface Props {
  content: EmailContent;
  category: 'marketing' | 'transactional';
  offerId?: string | null;
  offerValidHours?: number;
  language?: Language;
  adminEmail: string;
}

// Pré-visualização com os dados de um lojista real (ou os seus) e envio de teste.
export default function EmailPreviewPanel({ content, category, offerId, offerValidHours, language, adminEmail }: Props) {
  const [merchant, setMerchant] = useState<MerchantResult | null>(null);
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [loading, setLoading] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testTo, setTestTo] = useState(adminEmail);
  const [preview, setPreview] = useState<{ subject: string; html: string; notes: string[]; who: string } | null>(null);

  const payload = () => ({
    content,
    category,
    offer_id: offerId || null,
    offer_valid_hours: offerValidHours,
    user_id: merchant?.id || null,
    language: language || 'pt',
  });

  const show = async () => {
    setLoading(true);
    try {
      const result = await emailApi.preview(payload());
      setPreview({ subject: result.subject, html: result.html, notes: result.notes, who: result.merchant.email });
    } catch (error) {
      toast.error(errorMessage(error, 'Erro na pré-visualização'));
    } finally {
      setLoading(false);
    }
  };

  const sendTest = async () => {
    setTesting(true);
    try {
      const result = await emailApi.sendTest({ ...payload(), to: testTo });
      toast.success(`Teste enviado para ${result.to}`);
    } catch (error) {
      toast.error(errorMessage(error, 'Erro ao enviar teste'));
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="rounded-lg border p-3 space-y-3">
      <div className="grid gap-3 md:grid-cols-[1fr_auto] items-end">
        <div className="space-y-1.5">
          <Label className="text-xs">Ver como o lojista (opcional; sem escolher, usa a sua conta)</Label>
          <MerchantSearch value={merchant} onChange={setMerchant} />
        </div>
        <Button type="button" variant="outline" onClick={show} disabled={loading}>
          {loading ? <Loader className="mr-2 h-4 w-4 animate-spin" /> : <Eye className="mr-2 h-4 w-4" />}
          Pré-visualizar
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        <Input className="flex-1 min-w-[200px]" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="seu@email.com" />
        <Button type="button" variant="outline" onClick={sendTest} disabled={testing}>
          {testing ? <Loader className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
          Enviar teste
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">A pré-visualização e o teste usam o conteúdo como está aqui, mesmo sem salvar. O teste chega com "[Teste]" no assunto.</p>

      {preview && (
        <div className="space-y-2">
          {preview.notes.map((note) => (
            <p key={note} className="text-xs text-amber-600">{note}</p>
          ))}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-sm min-w-0">
              <span className="text-muted-foreground">Assunto:</span> {preview.subject}
              <span className="block text-xs text-muted-foreground">Dados de {preview.who}</span>
            </p>
            <ToggleGroup type="single" size="sm" value={device} onValueChange={(v) => v && setDevice(v as 'desktop' | 'mobile')}>
              <ToggleGroupItem value="desktop" aria-label="Computador"><Monitor className="h-4 w-4" /></ToggleGroupItem>
              <ToggleGroupItem value="mobile" aria-label="Celular"><Smartphone className="h-4 w-4" /></ToggleGroupItem>
            </ToggleGroup>
          </div>
          <div className="flex justify-center rounded-md bg-muted/40 p-2">
            <iframe
              title="Pré-visualização do e-mail"
              srcDoc={preview.html}
              sandbox=""
              className="rounded-md border bg-white transition-all"
              style={{ width: device === 'mobile' ? 375 : '100%', height: 560 }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
