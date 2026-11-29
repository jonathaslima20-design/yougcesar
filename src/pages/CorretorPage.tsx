import { useState, useEffect, useRef } from 'react';
import { useParams, useSearchParams, useLocation, useNavigationType } from 'react-router-dom';
import { Loader, CircleAlert as AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useCorretorData } from '@/hooks/useCorretorData';
import { usePlatformThemeSettings } from '@/hooks/usePlatformThemeSettings';
import { resolveStorefrontThemeId } from '@/lib/platformThemeSettings';
import { rememberStorefrontTheme } from '@/lib/storefrontThemeHint';
import { getOwnerPreviewTheme } from '@/lib/storefrontPreview';
import { getStorefrontAvailability, isViewingAsCustomer } from '@/lib/storefrontAvailability';
import { isWizardPreviewFrame, useWizardPreviewPatch } from '@/lib/wizardPreview';
import { OwnerDraftBar, StorefrontUnavailable, StorefrontUnderConstruction } from '@/components/corretor/StorefrontAvailabilityScreens';
import { useStoreScopedCart } from '@/contexts/CartContext';
import { STOREFRONT_THEME_OPTIONS } from '@/lib/appearanceDefaults';
import { useProductData } from '@/hooks/useProductData';
import { useProductSearch } from '@/hooks/useProductSearch';
import { useCorretorPageState } from '@/hooks/useCorretorPageState';
import type { CorretorPageState } from '@/contexts/CorretorPageStateContext';
import { useProductFilterMetadata } from '@/hooks/useProductFilterMetadata';
import { useServerSideProductSearch } from '@/hooks/useServerSideProductSearch';
import { useCategoryPagination } from '@/hooks/useCategoryPagination';
import { groupProductsByCategory } from '@/utils/productDisplayUtils';
import { logCategoryOperation } from '@/lib/categoryUtils';
import { useTranslation, type SupportedLanguage, type SupportedCurrency } from '@/lib/i18n';
import { updateMetaTags, getCorretorMetaTags } from '@/utils/metaTags';
import { scrollCoordinator } from '@/lib/scrollCoordinator';
import { StorefrontThemeProvider } from '@/contexts/StorefrontThemeContext';
import StorefrontThemedBody from '@/components/storefront-themes/StorefrontThemedBody';
import { useInventoryEnabledForStore } from '@/hooks/useInventoryEnabled';
import { useCheckoutSettingsForStore } from '@/hooks/useCheckoutSettings';
import { captureAffiliateClick, captureAffiliateClickBySlug } from '@/lib/affiliateUtils';

interface CorretorPageProps {
  customDomainSlug?: string;
}

export default function CorretorPage({ customDomainSlug }: CorretorPageProps = {}) {
  const { slug: paramSlug, affiliateSlug } = useParams();
  const slug = customDomainSlug || paramSlug;
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigationType = useNavigationType();

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [searchResultsPage, setSearchResultsPage] = useState(1);

  // Search results state
  const [serverSearchResults, setServerSearchResults] = useState<any[]>([]);
  const [allServerSearchResults, setAllServerSearchResults] = useState<any[]>([]);

  // Restoration flow state
  // Phase 1: detect return from product page
  // Phase 2: state has been read and applied (pagination/filters)
  // Phase 3: content is rendered, execute scroll
  const [restorationPhase, setRestorationPhase] = useState<'idle' | 'detecting' | 'restoring' | 'awaiting-content' | 'scrolling' | 'done'>('idle');
  const savedScrollPositionRef = useRef<number>(0);
  const restoredSearchPageRef = useRef<number | null>(null);
  const scrollRestorationTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const savedStateRef = useRef<CorretorPageState | null>(null);

  // User-initiated vs system-initiated search guard
  const userInitiatedSearchRef = useRef(false);
  const previousFiltersRef = useRef<any>(null);
  const productsContainerRef = useRef<HTMLDivElement>(null);
  const latestFiltersRef = useRef<any>(null);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pageSize = 100;

  // Load corretor data
  const { corretor: loadedCorretor, loading: corretorLoading, error: corretorError, preloadedAppearance } = useCorretorData({ slug });
  // Inside the setup wizard's preview iframe, unsaved fields typed in the wizard
  // are shown immediately (see lib/wizardPreview.ts); everywhere else this is a no-op.
  const corretor = useWizardPreviewPatch(loadedCorretor);
  const inWizardPreview = isWizardPreviewFrame();
  // Entering this store empties a cart left from another store.
  useStoreScopedCart(corretor?.id);
  const { settings: platformThemeSettings, loading: platformThemeLoading } = usePlatformThemeSettings();
  // "Eletrônicos" stores don't preload the whole catalog: their home shows carousels and
  // the grid comes from the server-side search. Which theme actually renders depends on
  // the platform switch, so hold the product load until that flag is known (only for
  // stores that picked "eletronicos" — everyone else starts loading immediately).
  // The owner's "Visualizar loja" preview (see lib/storefrontPreview.ts) overrides the active theme for
  // them only. The theme hint below still records the active theme, so visitors never inherit a preview.
  const previewThemeId = getOwnerPreviewTheme(corretor?.id);
  const activeThemeId = resolveStorefrontThemeId(corretor?.active_storefront_theme_id, platformThemeSettings, corretor?.id);
  const storefrontThemeId = resolveStorefrontThemeId(corretor?.active_storefront_theme_id, platformThemeSettings, corretor?.id, previewThemeId);
  const waitingForThemeFlag = corretor?.active_storefront_theme_id === 'eletronicos' && platformThemeLoading;
  const deferCatalog = storefrontThemeId === 'eletronicos';

  // Remember this store's resolved theme (see lib/storefrontThemeHint.ts) so the
  // platform footer knows what to guess on the very next visit, before this same
  // fetch resolves again. Keyed by hostname on a custom domain, so this covers
  // those too (no need to exclude them: see storefrontHintKey).
  useEffect(() => {
    if (corretor && !platformThemeLoading) {
      rememberStorefrontTheme(location.pathname, activeThemeId);
    }
  }, [corretor, platformThemeLoading, location.pathname, activeThemeId]);

  // Custom appearance (colors, fonts) applies to every store except the legacy
  // free plan: paying, on trial, or a draft being built in the setup wizard.
  // Same rule as ProductDetailsPage. Was 'active' only, which silently dropped
  // the colors of draft and trial stores.
  const isPaidPlan = !!corretor?.plan_status && corretor.plan_status !== 'free';
  const { inventoryEnabled, showStockOnStorefront, blockZeroStock } = useInventoryEnabledForStore(corretor?.id);
  const { settings: checkoutSettings } = useCheckoutSettingsForStore(corretor?.id);
  const cartEnabled = checkoutSettings.cartEnabled ?? true;

  const language: SupportedLanguage = corretor?.language || 'pt-BR';
  const currency: SupportedCurrency = corretor?.currency || 'BRL';
  const { t } = useTranslation(language);

  // Resolve affiliate attribution: the /:slug/:affiliateSlug path segment takes
  // priority over the legacy ?aff=CODE query param (both can't attribute at once).
  useEffect(() => {
    if (!corretor?.id || !corretor.affiliate_program_enabled) return;
    if (affiliateSlug) {
      captureAffiliateClickBySlug(corretor.id, affiliateSlug, location.pathname);
      return;
    }
    const affCode = searchParams.get('aff');
    if (affCode) captureAffiliateClick(corretor.id, affCode, location.pathname);
  }, [corretor?.id, corretor?.affiliate_program_enabled, affiliateSlug, searchParams, location.pathname]);

  const {
    allProducts,
    categorySettings,
    settings,
    loading: productsLoading,
    error: productsError,
    sizeTypeMapping,
    totalProducts,
    priceTiersMap,
    paginatedMode,
    paginatedProducts,
    currentProductPage,
    totalProductPages,
    loadProductPage,
  } = useProductData({
    userId: waitingForThemeFlag ? '' : corretor?.id || '',
    language,
    deferCatalog,
  });

  const { searchProducts, loading: serverSearchLoading } = useServerSideProductSearch();

  const {
    filteredProducts,
    isSearchActive,
    filters,
    handleSearch,
    searchQuery = '',
  } = useProductSearch({
    allProducts,
    settings,
    catalogDeferred: deferCatalog
  });

  const usePagination = paginatedMode && !isSearchActive;

  const {
    displayedCategories,
    currentCategoryIndex,
    totalCategories,
    hasNextCategory,
    loadNextCategory,
    resetToFirstCategory,
  } = useCategoryPagination({
    products: usePagination ? paginatedProducts : allProducts,
    categorySettings,
    language,
  });

  const { metadata: filterMetadata, loading: filterMetadataLoading } = useProductFilterMetadata({
    userId: corretor?.id || '',
    enabled: true
  });

  // Initialize page state hook - correctly passes searchResultsPage
  const pageStateHook = useCorretorPageState({
    slug: slug || '',
    currentPage: usePagination ? currentProductPage : currentPage,
    searchResultsPage,
    isSearchActive,
    filters,
    searchQuery,
    isRestoring: restorationPhase !== 'idle' && restorationPhase !== 'done',
  });

  // Initialize previousFiltersRef on first load
  useEffect(() => {
    if (previousFiltersRef.current === null) {
      previousFiltersRef.current = filters;
    }
  }, []);

  // ─── Server-side search ──────────────────────────────────────────────────────
  useEffect(() => {
    latestFiltersRef.current = filters;
  }, [filters]);

  useEffect(() => {
    if (!isSearchActive || !corretor?.id) {
      if (searchDebounceRef.current) {
        clearTimeout(searchDebounceRef.current);
        searchDebounceRef.current = null;
      }
      setAllServerSearchResults([]);
      setServerSearchResults([]);
      setSearchResultsPage(1);
      resetToFirstCategory();
      return;
    }

    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
    }

    const corretorId = corretor.id;
    const filtersSnapshot = { ...filters };

    searchDebounceRef.current = setTimeout(() => {
      const priceDefaults = {
        minPrice: settings?.priceRange?.minPrice ?? 0,
        maxPrice: settings?.priceRange?.maxPrice ?? 5000,
      };

      searchProducts(corretorId, filtersSnapshot, priceDefaults, inventoryEnabled).then((results) => {
        setAllServerSearchResults(results);

        if (restoredSearchPageRef.current !== null) {
          setSearchResultsPage(restoredSearchPageRef.current);
          restoredSearchPageRef.current = null;
        } else {
          setSearchResultsPage(1);
        }
      });
    }, 300);

    return () => {
      if (searchDebounceRef.current) {
        clearTimeout(searchDebounceRef.current);
        searchDebounceRef.current = null;
      }
    };
  }, [isSearchActive, filters, corretor?.id, searchProducts, resetToFirstCategory, settings?.priceRange?.minPrice, settings?.priceRange?.maxPrice, inventoryEnabled]);

  // Apply pagination to server search results
  useEffect(() => {
    if (allServerSearchResults.length > 0) {
      const offset = (searchResultsPage - 1) * pageSize;
      const paginated = allServerSearchResults.slice(offset, offset + pageSize);
      setServerSearchResults(paginated);
    }
  }, [allServerSearchResults, searchResultsPage, pageSize]);

  // ─── Scroll-to-top on user-initiated filter change ───────────────────────────
  useEffect(() => {
    if (userInitiatedSearchRef.current && restorationPhase === 'idle') {
      const filtersChanged = JSON.stringify(filters) !== JSON.stringify(previousFiltersRef.current);
      if (filtersChanged) {
        setTimeout(() => {
          requestAnimationFrame(() => {
            if (productsContainerRef.current) {
              productsContainerRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
            } else {
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }
          });
        }, 100);
        previousFiltersRef.current = filters;
      }
    }
  }, [filters, restorationPhase]);

  // Reset to page 1 only on user-initiated search
  useEffect(() => {
    if (userInitiatedSearchRef.current && isSearchActive && currentPage !== 1) {
      setCurrentPage(1);
    }
  }, [isSearchActive, currentPage]);

  // ─── Meta tags ───────────────────────────────────────────────────────────────
  useEffect(() => {
    if (corretor) {
      const metaConfig = getCorretorMetaTags(corretor, language, !!customDomainSlug);
      updateMetaTags(metaConfig);
    }
  }, [corretor, language]);

  // ─── Footer legal links (admin-gated per store, see UserDetailPage) ────────
  useEffect(() => {
    if (corretor?.id) {
      document.documentElement.setAttribute('data-footer-legal-links', String(corretor.show_footer_legal_links !== false));
    }
    return () => {
      document.documentElement.removeAttribute('data-footer-legal-links');
    };
  }, [corretor?.id, corretor?.show_footer_legal_links]);

  // ─── Cleanup ─────────────────────────────────────────────────────────────────
  useEffect(() => {
    return () => {
      if (scrollRestorationTimeoutRef.current) {
        clearTimeout(scrollRestorationTimeoutRef.current);
      }
    };
  }, []);

  // ─── RESTORATION FLOW ────────────────────────────────────────────────────────
  //
  // Phase 1 — DETECTING: triggered when location.state.from === 'product-detail'
  // Phase 2 — RESTORING: read saved state, apply filters/page
  // Phase 3 — AWAITING-CONTENT: wait for products + (if filtered) search results
  // Phase 4 — SCROLLING: scroll to saved position
  // Phase 5 — DONE

  // Phase 1: detect return from product page
  //
  // Two ways a shopper can land back here after viewing a product:
  //   1. An in-app "voltar"/breadcrumb/logo link — it stamps `state.from` on this
  //      navigation (a forward push disguised as "back").
  //   2. The browser's OWN back/forward button or gesture — no such state exists on
  //      that history entry, but React Router reports the navigation type as "POP"
  //      for it (true history back/forward), unlike "PUSH"/"REPLACE" for normal
  //      clicks. Restoration is still gated by having a matching, recent saved state
  //      below, so a first-ever visit (also reported as "POP") safely no-ops.
  useEffect(() => {
    const cameFromProductPage = location.state?.from === 'product-detail' || navigationType === 'POP';
    if (cameFromProductPage && restorationPhase === 'idle') {
      const savedState = pageStateHook.restoreCurrentState();
      if (savedState && savedState.slug === slug) {
        savedStateRef.current = savedState;
        savedScrollPositionRef.current = savedState.scrollPosition;
        setRestorationPhase('restoring');
        scrollCoordinator.startScrollRestoration();
      }
    }
  }, [location.state?.from, navigationType, slug]);

  // Phase 2: apply saved state (filters, page) — wait until data is loaded
  useEffect(() => {
    if (restorationPhase !== 'restoring') return;
    if (corretorLoading || productsLoading) return;

    const savedState = savedStateRef.current;
    if (!savedState || savedState.slug !== slug) {
      setRestorationPhase('done');
      scrollCoordinator.endScrollRestoration();
      return;
    }

    if (savedState.isSearchActive && savedState.filters) {
      // Store which search-results page to apply once server search completes
      restoredSearchPageRef.current = savedState.currentPage >= 1 ? savedState.currentPage : 1;
      // Trigger the server search — results will come in via the search useEffect above
      handleSearch(savedState.filters);
      previousFiltersRef.current = savedState.filters;
      userInitiatedSearchRef.current = false;
      setRestorationPhase('awaiting-content');
    } else if (usePagination && savedState.currentPage > 1) {
      loadProductPage(savedState.currentPage).then(() => {
        setRestorationPhase('awaiting-content');
      });
      userInitiatedSearchRef.current = false;
    } else {
      if (savedState.currentPage > 1) {
        setCurrentPage(savedState.currentPage);
      }
      userInitiatedSearchRef.current = false;
      setRestorationPhase('awaiting-content');
    }
  }, [restorationPhase, corretorLoading, productsLoading, slug, usePagination, loadProductPage]);

  // Phase 3: wait for content to be rendered, then scroll
  // For filtered search: wait until server search results arrive AND pagination is applied
  // For normal view: wait until products are rendered
  useEffect(() => {
    if (restorationPhase !== 'awaiting-content') return;

    const savedState = savedStateRef.current;
    if (!savedState || savedScrollPositionRef.current <= 0) {
      setRestorationPhase('done');
      scrollCoordinator.endScrollRestoration();
      return;
    }

    const isFiltered = savedState.isSearchActive && savedState.filters;

    // For filtered: wait for search to finish AND results to be sliced into serverSearchResults
    if (isFiltered) {
      if (serverSearchLoading || serverSearchResults.length === 0) return;
    } else {
      // For normal: wait until products have loaded
      if (productsLoading) return;
    }

    setRestorationPhase('scrolling');
  }, [restorationPhase, serverSearchLoading, serverSearchResults.length, productsLoading]);

  // Phase 4: perform the actual scroll with retries
  useEffect(() => {
    if (restorationPhase !== 'scrolling') return;

    const targetY = savedScrollPositionRef.current;
    if (targetY <= 0) {
      setRestorationPhase('done');
      scrollCoordinator.endScrollRestoration();
      return;
    }

    let attempts = 0;
    let finished = false;
    const maxAttempts = 8;
    const delays = [50, 100, 150, 250, 400, 600, 900, 1200];
    // Retries only exist for pages still too short to reach targetY (products or
    // images still loading). They must stop as soon as the position is reached or
    // the shopper touches the page — otherwise each pending retry yanks them back
    // to the saved spot while they're already scrolling (~3.6s of fighting).
    const userInputEvents = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

    const finish = () => {
      if (finished) return;
      finished = true;
      if (scrollRestorationTimeoutRef.current) {
        clearTimeout(scrollRestorationTimeoutRef.current);
        scrollRestorationTimeoutRef.current = null;
      }
      userInputEvents.forEach((evt) => window.removeEventListener(evt, finish));
      setRestorationPhase('done');
      scrollCoordinator.endScrollRestoration();
    };

    userInputEvents.forEach((evt) => window.addEventListener(evt, finish, { passive: true }));

    const tryScroll = () => {
      if (finished) return;
      window.scrollTo(0, targetY);
      attempts++;

      const reached = Math.abs(window.scrollY - targetY) <= 2;
      if (reached || attempts >= maxAttempts) {
        finish();
      } else {
        scrollRestorationTimeoutRef.current = setTimeout(tryScroll, delays[attempts]);
      }
    };

    requestAnimationFrame(tryScroll);

    // Safety cleanup in case something goes wrong
    const safetyTimeout = setTimeout(finish, 8000);

    return () => {
      clearTimeout(safetyTimeout);
      userInputEvents.forEach((evt) => window.removeEventListener(evt, finish));
      if (scrollRestorationTimeoutRef.current) {
        clearTimeout(scrollRestorationTimeoutRef.current);
      }
    };
  }, [restorationPhase]);

  // Clear cached saved state once restoration is complete
  useEffect(() => {
    if (restorationPhase === 'done') {
      savedStateRef.current = null;
    }
  }, [restorationPhase]);

  // ─── Derived display data ─────────────────────────────────────────────────────
  const productsToDisplay = isSearchActive
    ? serverSearchResults
    : usePagination
      ? paginatedProducts
      : allProducts;

  const organizedProducts = isSearchActive
    ? groupProductsByCategory(productsToDisplay, categorySettings, language)
    : usePagination
      ? groupProductsByCategory(productsToDisplay, categorySettings, language)
      : displayedCategories;

  // ─── Handlers ────────────────────────────────────────────────────────────────
  const handlePageChange = (newPage: number) => {
    const currentScrollPosition = window.scrollY || document.documentElement.scrollTop;
    pageStateHook.saveCurrentState(currentScrollPosition);

    if (isSearchActive) {
      setSearchResultsPage(newPage);
      setTimeout(() => {
        requestAnimationFrame(() => {
          if (productsContainerRef.current) {
            productsContainerRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        });
      }, 50);
    } else if (usePagination) {
      loadProductPage(newPage).then(() => {
        requestAnimationFrame(() => {
          if (productsContainerRef.current) {
            productsContainerRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        });
      });
    } else {
      setCurrentPage(newPage);
      setTimeout(() => {
        requestAnimationFrame(() => {
          if (productsContainerRef.current) {
            productsContainerRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        });
      }, 50);
    }
  };

  // ─── Loading / Error states ───────────────────────────────────────────────────
  if (corretorLoading || productsLoading || filterMetadataLoading) {
    return (
      <div className="flex-1 flex items-center justify-center min-h-screen">
        <div className="text-center">
          <Loader className="h-8 w-8 animate-spin text-primary mx-auto mb-4" />
          <p className="text-muted-foreground">{t('messages.loading_storefront')}</p>
        </div>
      </div>
    );
  }

  if (corretorError || !corretor) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center min-h-screen gap-4">
        <AlertCircle className="h-12 w-12 text-destructive" />
        <h1 className="text-2xl font-bold">{t('messages.user_not_found')}</h1>
        <p className="text-muted-foreground text-center max-w-md">
          {t('messages.user_not_exists')}
        </p>
        <Button asChild>
          <a href="/">{t('messages.back_to_home')}</a>
        </Button>
      </div>
    );
  }

  const availability = getStorefrontAvailability(corretor);

  if (availability === 'unavailable') {
    return <StorefrontUnavailable />;
  }

  // Unpublished store (never paid): visitors get "Loja em construção"; only the
  // logged-in owner sees the real storefront, with the draft bar on top.
  if (availability === 'draft' || (availability === 'draft_owner' && isViewingAsCustomer())) {
    return <StorefrontUnderConstruction name={corretor.name} avatarUrl={corretor.avatar_url} ownerPreview={availability === 'draft_owner'} />;
  }

  logCategoryOperation('CORRETOR_PAGE_RENDER', {
    corretorId: corretor.id,
    corretorName: corretor.name,
    totalProducts,
    loadedProducts: allProducts.length,
    productsDisplayed: productsToDisplay.length,
    organizedCategories: Object.keys(organizedProducts).length,
    currentCategoryPage: currentCategoryIndex + 1,
    totalCategoryPages: totalCategories,
    isSearchActive,
    usingServerSearch: isSearchActive,
    filterMetadataCount: {
      categories: filterMetadata.categories.length,
      brands: filterMetadata.brands.length,
      genders: filterMetadata.genders.length,
      sizes: filterMetadata.sizes.length
    },
    language,
    currency
  });

  return (
    <StorefrontThemeProvider
      userId={corretor.id}
      isPaidPlan={isPaidPlan}
      themeId={storefrontThemeId}
      preloadedAppearance={preloadedAppearance}
    >
      {availability === 'draft_owner' && !inWizardPreview && <OwnerDraftBar />}
      {previewThemeId && previewThemeId !== activeThemeId && (
        <div className="sticky top-0 z-[60] flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-amber-100 px-4 py-2 text-center text-sm text-amber-900 border-b border-amber-300">
          <span>
            Pré-visualização do tema E-commerce. Seus clientes ainda veem o tema {STOREFRONT_THEME_OPTIONS.find((t) => t.value === activeThemeId)?.label}.
          </span>
          <a href={`/${corretor.slug}`} className="font-semibold underline underline-offset-2">
            Sair da pré-visualização
          </a>
        </div>
      )}
      <StorefrontThemedBody
        corretor={corretor}
        language={language}
        currency={currency}
        cartEnabled={cartEnabled}
        onlineSalesEnabled={!!checkoutSettings.onlinePaymentEnabled}
        allProducts={allProducts}
        filterMetadata={filterMetadata}
        categorySettings={categorySettings}
        settings={settings}
        sizeTypeMapping={sizeTypeMapping}
        filters={filters}
        onFiltersChange={(newFilters) => {
          userInitiatedSearchRef.current = true;
          handleSearch(newFilters);
        }}
        productsContainerRef={productsContainerRef}
        productsError={productsError}
        productsLoading={productsLoading}
        organizedProducts={organizedProducts}
        t={t}
        inventoryEnabled={inventoryEnabled}
        showStockOnStorefront={showStockOnStorefront}
        blockZeroStock={blockZeroStock}
        priceTiersMap={priceTiersMap}
        onProductNavigate={() => {
          const currentScrollPosition = window.scrollY || document.documentElement.scrollTop;
          pageStateHook.saveCurrentState(currentScrollPosition);
        }}
        isSearchActive={isSearchActive}
        searchResultsPage={searchResultsPage}
        allServerSearchResults={allServerSearchResults}
        serverSearchLoading={serverSearchLoading}
        handlePageChange={handlePageChange}
        usePagination={usePagination}
        currentProductPage={currentProductPage}
        totalProductPages={totalProductPages}
        totalProducts={totalProducts}
        pageSize={pageSize}
        hasNextCategory={hasNextCategory}
        loadNextCategory={loadNextCategory}
      />
    </StorefrontThemeProvider>
  );
}
