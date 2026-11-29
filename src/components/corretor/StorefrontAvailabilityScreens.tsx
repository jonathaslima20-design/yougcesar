import { Link } from 'react-router-dom';
import { CircleAlert as AlertCircle, Eye, Hammer } from 'lucide-react';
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

/** What visitors see on a store that was built but never published (paid for). */
export function StorefrontUnderConstruction({ name, avatarUrl }: { name: string; avatarUrl?: string | null }) {
  return (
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
  );
}

/**
 * Thin bar on top of the real storefront, shown only to the owner of an unpublished
 * store, so it's obvious nobody else can see it yet and how to change that.
 */
export function OwnerDraftBar() {
  return (
    <div className="sticky top-0 z-50 w-full bg-neutral-900 text-white">
      <div className="container mx-auto flex items-center justify-between gap-3 px-4 py-2 text-xs sm:text-sm">
        <span className="flex min-w-0 items-center gap-2">
          <Eye className="h-4 w-4 shrink-0" />
          <span className="truncate">
            <strong className="font-semibold">Rascunho.</strong> Só você está vendo esta vitrine.
          </span>
        </span>
        <Button asChild size="sm" variant="secondary" className="h-8 shrink-0 rounded-full">
          <Link to={`/dashboard?${PUBLISH_QUERY_PARAM}=1`}>Publicar vitrine</Link>
        </Button>
      </div>
    </div>
  );
}
