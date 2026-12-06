import { useEffect, useState } from 'react';
import { Loader, Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { emailApi, type MerchantResult } from '@/lib/emailMarketingAdmin';
import { PLAN_STATUS_LABEL } from './emailUi';

// Busca de lojista por e-mail, nome ou endereço da loja.
export default function MerchantSearch({
  value,
  onChange,
  placeholder = 'Buscar lojista por e-mail, nome ou loja',
}: {
  value: MerchantResult | null;
  onChange: (merchant: MerchantResult | null) => void;
  placeholder?: string;
}) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<MerchantResult[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        setResults((await emailApi.searchMerchants(q.trim())).merchants);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [q]);

  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-sm">
        <div className="min-w-0">
          <p className="font-medium truncate">{value.name || 'Sem nome'}</p>
          <p className="text-xs text-muted-foreground truncate">{value.email}</p>
        </div>
        <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => onChange(null)} aria-label="Trocar lojista">
          <X className="h-4 w-4" />
        </Button>
      </div>
    );
  }

  return (
    <div className="relative">
      <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
      <Input className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} />
      {loading && <Loader className="h-4 w-4 absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-muted-foreground" />}
      {results.length > 0 && (
        <div className="absolute z-50 mt-1 w-full rounded-md border bg-popover shadow-md max-h-72 overflow-y-auto">
          {results.map((m) => (
            <button
              key={m.id}
              type="button"
              className="w-full text-left px-3 py-2 hover:bg-muted text-sm"
              onClick={() => {
                onChange(m);
                setQ('');
                setResults([]);
              }}
            >
              <p className="font-medium">{m.name || 'Sem nome'} <span className="text-xs text-muted-foreground">· {PLAN_STATUS_LABEL[m.plan_status || ''] || m.plan_status}</span></p>
              <p className="text-xs text-muted-foreground">{m.email}{m.slug ? ` · /${m.slug}` : ''}</p>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
