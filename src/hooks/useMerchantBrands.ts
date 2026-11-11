import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

const PAGE_SIZE = 1000;
const MAX_PAGES = 20;

// Same rules as the normalize_product_text_fields DB trigger: trim (including
// non-breaking spaces) and collapse inner whitespace. Letter case is kept.
export function normalizeBrandSpacing(value: string): string {
  return value.replace(/[\s ]+/g, ' ').trim();
}

export function brandKey(value: string): string {
  return normalizeBrandSpacing(value).toLocaleLowerCase('pt-BR');
}

// Distinct brands a merchant already uses, one entry per brand regardless of
// spacing or letter case. When a brand was typed several ways ("Nike", "NIKE"),
// the spelling used on the most products wins.
export function useMerchantBrands(userId?: string) {
  const [brands, setBrands] = useState<string[]>([]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;

    (async () => {
      // key -> spelling -> product count
      const counts = new Map<string, Map<string, number>>();

      for (let page = 0; page < MAX_PAGES; page++) {
        const from = page * PAGE_SIZE;
        const { data, error } = await supabase
          .from('products')
          .select('brand')
          .eq('user_id', userId)
          .not('brand', 'is', null)
          .neq('brand', '')
          .range(from, from + PAGE_SIZE - 1);

        if (error || !data) break;

        for (const row of data as { brand: string | null }[]) {
          if (!row.brand) continue;
          const spelling = normalizeBrandSpacing(row.brand);
          if (!spelling) continue;
          const key = brandKey(spelling);
          const spellings = counts.get(key) ?? new Map<string, number>();
          spellings.set(spelling, (spellings.get(spelling) ?? 0) + 1);
          counts.set(key, spellings);
        }

        if (data.length < PAGE_SIZE) break;
      }

      if (cancelled) return;

      const result = Array.from(counts.values()).map((spellings) =>
        Array.from(spellings.entries()).sort((a, b) => b[1] - a[1])[0][0]
      );
      result.sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }));
      setBrands(result);
    })();

    return () => {
      cancelled = true;
    };
  }, [userId]);

  return brands;
}
