import { supabase } from './supabase';
import { attachSnapshotChildren, SNAPSHOT_PRODUCT_COLUMNS, type ProductSnapshot } from './bulkImportPreview';
import { generateBulkImportXlsxFromRows, type BulkImportSheetRow } from './bulkImportXlsx';

const PAGE_SIZE = 1000;

const yesNo = (v: boolean | null | undefined) => (v ? 'sim' : 'nao');
const numOrBlank = (v: number | null | undefined) => (v === null || v === undefined ? '' : Number(v));

// Variant stock rows whose color/size/flavor was removed from the product
// still exist in product_variant_stock ("orphans"); only export what's offered.
function offeredStock(p: ProductSnapshot) {
  const has = (list: string[] | null, v: string | null) =>
    !v || (list || []).some((x) => x.trim().toLowerCase() === v.trim().toLowerCase());
  return p.variantStock.filter((v) => has(p.colors, v.color) && has(p.sizes, v.size) && has(p.flavors, v.flavor));
}

function productToRows(p: ProductSnapshot, grupoId: string): BulkImportSheetRow[] {
  const tracksStock = !!p.track_inventory;
  const head: BulkImportSheetRow = {
    id: p.id,
    grupo_id: grupoId,
    sku: p.sku || '',
    titulo: p.title || '',
    descricao: p.description || '',
    categorias: (p.category || []).join(';'),
    marca: p.brand || '',
    modelo: p.model || '',
    condicao: p.condition || '',
    genero: p.gender || '',
    status: p.status || '',
    visivel_na_vitrine: yesNo(p.is_visible_on_storefront),
    peso_kg: numOrBlank(p.weight_kg),
    altura_cm: numOrBlank(p.height_cm),
    largura_cm: numOrBlank(p.width_cm),
    comprimento_cm: numOrBlank(p.length_cm),
    preco: numOrBlank(p.price),
    preco_promocional: numOrBlank(p.discounted_price),
    controla_estoque: yesNo(tracksStock),
    imagens: p.images.join('|'),
  };

  if (p.has_weight_variants && p.weightVariants.length > 0) {
    return p.weightVariants.map((w, i) => ({
      ...(i === 0 ? head : { grupo_id: grupoId }),
      variacao_preco: w.label,
      preco_variacao: Number(w.price),
      preco_promocional_variacao: numOrBlank(w.discounted_price),
    }));
  }

  const stock = offeredStock(p);
  if (stock.length > 0) {
    return stock.map((v, i) => ({
      ...(i === 0 ? head : { grupo_id: grupoId }),
      cor: v.color || '',
      tamanho: v.size || '',
      sabor: v.flavor || '',
      // Blank instead of a number when stock isn't tracked, so re-importing
      // doesn't silently turn inventory control on.
      estoque_variante: tracksStock ? v.quantity : '',
    }));
  }

  return [{ ...head, estoque_variante: tracksStock ? (p.stock_quantity ?? 0) : '' }];
}

export async function exportProductsForEditing(userId: string): Promise<{ blob: Blob; count: number }> {
  const rows: Omit<ProductSnapshot, 'variantStock' | 'weightVariants' | 'images'>[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('products')
      .select(SNAPSHOT_PRODUCT_COLUMNS)
      .eq('user_id', userId)
      .order('created_at', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...((data || []) as unknown as typeof rows));
    if (!data || data.length < PAGE_SIZE) break;
  }

  const products = await attachSnapshotChildren(rows);
  const sheetRows = products.flatMap((p) => productToRows(p, p.sku?.trim() || p.id.slice(0, 8)));
  const blob = await generateBulkImportXlsxFromRows(sheetRows);
  return { blob, count: products.length };
}
