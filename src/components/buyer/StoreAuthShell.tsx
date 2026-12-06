import { createContext, useContext, useEffect, useMemo, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Loader, Lock } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useCorretorData } from '@/hooks/useCorretorData';
import { usePlatformThemeSettings } from '@/hooks/usePlatformThemeSettings';
import { useStorefrontAppearance } from '@/hooks/useStorefrontAppearance';
import { resolveStorefrontThemeId } from '@/lib/platformThemeSettings';
import { getRadiusPx, loadGoogleFont } from '@/lib/appearanceDefaults';
import { getInitials } from '@/lib/utils';

interface StoreAuthBrand {
  storeName: string;
  storeSlug: string;
  // Estilo do botão principal com as cores da vitrine. Vazio quando a loja
  // não tem aparência própria ativa — aí o botão usa o padrão do app.
  buttonStyle: CSSProperties | undefined;
  accentColor: string | undefined;
}

const StoreAuthBrandContext = createContext<StoreAuthBrand | null>(null);

export function useStoreAuthBrand() {
  return useContext(StoreAuthBrandContext);
}

interface StoreAuthShellProps {
  storeSlug: string;
  children: ReactNode;
}

// Moldura das telas de acesso do comprador (entrar, criar conta, recuperar
// senha): logo, nome, cores e fonte da loja. O VitrineTurbo aparece só no
// rodapé — o comprador nunca sente que saiu da loja.
export function StoreAuthShell({ storeSlug, children }: StoreAuthShellProps) {
  const { corretor, loading, preloadedAppearance } = useCorretorData({ slug: storeSlug });
  const { settings: platformThemeSettings } = usePlatformThemeSettings();
  const themeId = resolveStorefrontThemeId(corretor?.active_storefront_theme_id, platformThemeSettings, corretor?.id);
  const isPaidPlan = !!corretor?.plan_status && corretor.plan_status !== 'free';
  const { appearance, isCustomized } = useStorefrontAppearance(
    corretor?.id,
    themeId,
    isPaidPlan ? preloadedAppearance : undefined
  );
  const themed = !!corretor && isPaidPlan && isCustomized && appearance.is_active;

  useEffect(() => {
    if (themed) {
      loadGoogleFont(appearance.font_family);
      loadGoogleFont(appearance.heading_font_family);
    }
  }, [themed, appearance.font_family, appearance.heading_font_family]);

  const brand = useMemo<StoreAuthBrand | null>(() => {
    if (!corretor) return null;
    return {
      storeName: corretor.name,
      storeSlug,
      buttonStyle: themed
        ? {
            backgroundColor: appearance.button_bg_color,
            color: appearance.button_text_color,
            borderRadius: getRadiusPx(appearance.button_border_radius),
          }
        : undefined,
      accentColor: themed ? appearance.accent_color : undefined,
    };
  }, [corretor, storeSlug, themed, appearance]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!corretor || !brand) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-background text-center px-4">
        <p className="text-muted-foreground">Loja não encontrada.</p>
        <Link to="/" className="text-sm text-primary hover:underline">
          Voltar ao início
        </Link>
      </div>
    );
  }

  const logo = corretor.avatar_url || undefined;
  const pageStyle: CSSProperties | undefined = themed
    ? { fontFamily: `'${appearance.font_family}', sans-serif` }
    : undefined;

  return (
    <StoreAuthBrandContext.Provider value={brand}>
      <div className="min-h-screen flex flex-col bg-muted/30" style={pageStyle}>
        <header className="bg-background border-b">
          <div className="max-w-md mx-auto flex items-center gap-3 px-4 py-3">
            <Link to={`/${storeSlug}`} className="flex items-center gap-3 min-w-0">
              <Avatar className="h-9 w-9 border bg-muted">
                <AvatarImage src={logo} alt={corretor.name} className="object-cover" />
                <AvatarFallback className="text-xs">{getInitials(corretor.name)}</AvatarFallback>
              </Avatar>
              <span
                className="font-semibold truncate"
                style={themed ? { fontFamily: `'${appearance.heading_font_family}', sans-serif` } : undefined}
              >
                {corretor.name}
              </span>
            </Link>
            <span className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground shrink-0">
              <Lock className="h-3 w-3" />
              Ambiente seguro
            </span>
          </div>
        </header>

        <main className="flex-1 w-full max-w-md mx-auto px-4 py-8">
          <Link to={`/${storeSlug}`} className="mb-4 inline-block text-sm text-muted-foreground hover:underline">
            ← Voltar para a loja
          </Link>
          {children}
        </main>

        <footer className="py-6 text-center text-[11px] text-muted-foreground">
          Loja criada com{' '}
          <a href="/" className="hover:underline">
            VitrineTurbo
          </a>
        </footer>
      </div>
    </StoreAuthBrandContext.Provider>
  );
}
