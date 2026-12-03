import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { supabase } from '@/lib/supabase';

interface StripClient {
  id: string;
  business_name: string;
  avatar_url: string;
}

const MAX_STORES = 6;

function initials(name: string) {
  return name
    .split(' ')
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('');
}

function StoreAvatar({ client }: { client: StripClient }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="h-11 w-11 rounded-full overflow-hidden bg-white border hairline flex items-center justify-center">
      {failed ? (
        <span className="font-display font-semibold text-[12px] text-ink-500">{initials(client.business_name)}</span>
      ) : (
        <img
          src={client.avatar_url}
          alt=""
          width={44}
          height={44}
          decoding="async"
          className="h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}

/**
 * Prova social logo abaixo dos botões do hero: lojas reais (logo e nome) e o
 * total de lojas. Sem link: no hero, mandar o visitante para outra loja é
 * tirá-lo da landing antes de ele entender a oferta. A altura fica reservada
 * enquanto carrega, para o hero não pular.
 */
export default function HeroStoreStrip() {
  const { t } = useTranslation('landing');
  const [clients, setClients] = useState<StripClient[] | null>(null);

  useEffect(() => {
    let active = true;
    supabase
      .from('banner_clients')
      .select('id, business_name, avatar_url')
      .eq('is_active', true)
      .not('avatar_url', 'is', null)
      .order('display_order', { ascending: true })
      .limit(MAX_STORES)
      .then(({ data, error }) => {
        if (active) setClients(error ? [] : ((data as StripClient[]) ?? []));
      });
    return () => {
      active = false;
    };
  }, []);

  if (clients && clients.length === 0) {
    // sem lojas cadastradas: fica só o total, para não sumir a prova social
    return (
      <p className="font-mono-label uppercase text-[11px] text-ink-500 mt-6">{t('hero.badge')}</p>
    );
  }

  return (
    <div className="mt-6 min-h-[68px]" aria-label={t('hero.badge')}>
      <ul className="flex items-start gap-3 sm:gap-4">
        {(clients ?? Array.from({ length: 4 }, () => null)).map((client, i) => (
          // no celular cabem 4 lojas + o total; a 5ª e a 6ª só a partir de sm
          <li key={client?.id ?? `s${i}`} className={`flex flex-col items-center gap-1.5 w-14 ${i >= 4 ? 'hidden sm:flex' : ''}`}>
            {client ? (
              <StoreAvatar client={client} />
            ) : (
              <div className="h-11 w-11 rounded-full bg-ink-100 animate-pulse" />
            )}
            <span className="text-[10px] leading-tight text-ink-700 text-center w-full truncate">
              {client?.business_name ?? ' '}
            </span>
          </li>
        ))}
        <li className="flex flex-col items-center gap-1.5 w-14">
          <div className="h-11 w-11 rounded-full bg-ink-900 flex items-center justify-center">
            <span className="font-display font-semibold text-white text-[11px] tracking-[-0.02em] leading-none">
              {t('hero.storesCount')}
            </span>
          </div>
          <span className="text-[10px] leading-tight text-ink-700 text-center w-full truncate">{t('hero.storesLabel')}</span>
        </li>
      </ul>
    </div>
  );
}
