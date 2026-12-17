import { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { filterProducts, parseUrlFilters, type ProductFilters } from '@/utils/productDisplayUtils';
import { logCategoryOperation, sanitizeCategoryName } from '@/lib/categoryUtils';
import type { Product } from '@/types';

interface UseProductSearchProps {
  allProducts: Product[];
  settings: any;
  /** The catalog isn't preloaded (see useProductData.deferCatalog), so URL filters must still apply. */
  catalogDeferred?: boolean;
}

interface UseProductSearchReturn {
  filteredProducts: Product[];
  isSearchActive: boolean;
  filters: ProductFilters;
  handleSearch: (newFilters: ProductFilters) => void;
  setFilters: (filters: ProductFilters) => void;
}

/**
 * Custom hook for managing product search and filtering
 */
export function useProductSearch({
  allProducts,
  settings,
  catalogDeferred = false
}: UseProductSearchProps): UseProductSearchReturn {
  const [searchParams] = useSearchParams();
  const [filteredProducts, setFilteredProducts] = useState<Product[]>([]);
  const [isSearchActive, setIsSearchActive] = useState(false);
  const [filters, setFilters] = useState<ProductFilters>({
    query: '',
    status: 'todos',
    minPrice: 0,
    maxPrice: 5000,
    category: 'todos',
    brand: 'todos',
    gender: 'todos',
    sizes: 'todos',
    condition: 'todos'
  });

  // The store's configured price range only arrives with `settings`, after the first
  // render. Until the shopper touches the price, keep the filter's price at that range
  // (instead of the hardcoded 0–5000) so the filter opens at the merchant's full range.
  const syncedPriceRef = useRef<[number, number]>([0, 5000]);
  const configuredMin = settings?.priceRange?.minPrice;
  const configuredMax = settings?.priceRange?.maxPrice;
  useEffect(() => {
    if (configuredMin === undefined || configuredMax === undefined) return;
    const [prevMin, prevMax] = syncedPriceRef.current;
    syncedPriceRef.current = [configuredMin, configuredMax];
    setFilters(prev =>
      prev.minPrice === prevMin && prev.maxPrice === prevMax
        ? { ...prev, minPrice: configuredMin, maxPrice: configuredMax }
        : prev
    );
  }, [configuredMin, configuredMax]);

  // Initialize filtered products
  useEffect(() => {
    setFilteredProducts(allProducts);
  }, [allProducts]);

  // Apply URL filters when products and settings are loaded
  useEffect(() => {
    if ((allProducts.length > 0 || catalogDeferred) && settings) {
      const urlCategory = searchParams.get('category');
      const urlQuery = searchParams.get('query');
      
      if (urlCategory || urlQuery) {
        logCategoryOperation('APPLYING_URL_FILTERS', { 
          urlCategory, 
          urlQuery,
          productsLoaded: allProducts.length,
          settingsLoaded: !!settings
        });
        
        const urlFilters = parseUrlFilters(searchParams, settings);
        
        handleSearch(urlFilters);
      }
    }
  }, [allProducts, settings, searchParams]);

  const handleSearch = (newFilters: ProductFilters) => {
    // Update filters state
    setFilters(newFilters);
    
    // Use the extracted filter function
    const result = filterProducts(allProducts, newFilters, settings);
    setFilteredProducts(result.filteredProducts);
    setIsSearchActive(result.isSearchActive);
  };

  return {
    filteredProducts,
    isSearchActive,
    filters,
    handleSearch,
    setFilters
  };
}