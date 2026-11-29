import { Link } from 'react-router-dom';
import { CircleAlert as AlertCircle, EyeOff, Hammer } from 'lucide-react';
import { VIEW_AS_CUSTOMER_PARAM, VIEW_AS_CUSTOMER_VALUE } from '@/lib/storefrontAvailability';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { getInitials } from '@/lib/utils';

export const PUBLISH_QUERY_PARAM = 'publicar';

/** Blocked / suspended / expired store. Same screen the storefront always showed. */
export function StorefrontUnavailable() {
  return (
    <div className="flex-1 flex flex-col items-center justify-center min-h-screen gap-6 px-4">
      <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center">
        <AlertCircle className="h-8 w-8 text-muted-foreground" />
      </div>
      <div className="text-center max-w-md">
        <h1 className="text-2xl font-bold mb-2">Este catálogo não está ativo</h1>
        <p className="text-muted-foreground">
          O acesso a este catálogo está suspenso. Para compras ou dúvidas, fale diretamente com o vendedor.
        </p>
      </div>
      <Button variant="outline" asChild>
        <a href="/">Voltar ao Início</a>
      </Button>
    </div>
  );
}

/**
 * What visitors see on a store that was built but never published (paid for).
 * `ownerPreview`: the owner chose "Ver como cliente"; a strip on top takes them back.
 */
export function StorefrontUnderConstruction({ name, avatarUrl, ownerPreview = false }: { name: string; avatarUrl?: string | null; ownerPreview?: boolean }) {
  return (
    <>
    {ownerPreview && (
      <div className="sticky top-0 z-50 w-full bg-amber-400 text-neutral-950">
        <div className="container mx-auto flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs sm:text-sm">
          <span className="font-medium">Você está vendo a loja como um cliente vê agora.</span>
          <span className="flex items-center gap-2">
            <a href={window.location.pathname} className="underline underline-offset-2">Voltar para a minha prévia</a>
            <Button asChild size="sm" className="h-8 rounded-full bg-neutral-950 text-white hover:bg-neutral-800">
              <Link to={`/dashboard?${PUBLISH_QUERY_PARAM}=1`}>Publicar vitrine</Link>
            </Button>
          </span>
        </div>
      </div>
    )}
    <div className="flex-1 flex flex-col items-center justify-center min-h-screen gap-6 px-4">
      <Avatar className="w-24 h-24 border-4 border-background bg-muted shadow-lg">
        <AvatarImage src={avatarUrl || undefined} alt={name} className="object-cover" />
        <AvatarFallback className="text-2xl">{getInitials(name)}</AvatarFallback>
      </Avatar>
      <div className="text-center max-w-md space-y-2">
        <div className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs text-muted-foreground">
          <Hammer className="h-3.5 w-3.5" />
          Loja em construção
        </div>
        <h1 className="text-2xl font-bold">{name}</h1>
        <p className="text-muted-foreground">
          Esta loja está sendo preparada e logo estará no ar. Volte em breve.
        </p>
      </div>
    </div>
    </>
  );
}

/**
 * Bar on top of the real storefront, shown only to the owner of an unpublished
 * store. Deliberately loud (amber, not the store's colors) so the page never
 * reads as "already published", with a way to see what visitors actually get.
 */
export function OwnerDraftBar() {
  const customerUrl = `${window.location.pathname}?${VIEW_AS_CUSTOMER_PARAM}=${VIEW_AS_CUSTOMER_VALUE}`;
  return (
    <div className="sticky top-0 z-50 w-full border-b border-amber-500 bg-amber-400 text-neutral-950">
      <div className="container mx-auto flex flex-col gap-2 px-4 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between sm:text-sm">
        <span className="flex min-w-0 items-start gap-2">
          <EyeOff className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <strong className="font-semibold">Vitrine em rascunho: só você está vendo.</strong>{' '}
            Seus clientes ainda veem “Loja em construção”.
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <a href={customerUrl} className="underline underline-offset-2">Ver como cliente</a>
          <Button asChild size="sm" className="h-8 rounded-full bg-neutral-950 text-white hover:bg-neutral-800">
            <Link to={`/dashboard?${PUBLISH_QUERY_PARAM}=1`}>Publicar vitrine</Link>
          </Button>
        </span>
      </div>
    </div>
  );
}
