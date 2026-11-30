import { supabase } from './supabase';
import type { BulkImportGroup } from './bulkImportUtils';

export type BulkImportMode = 'upsert' | 'update_only' | 'create_only';

// Everything the preview (and the edit-ready export) needs to know about an
// existing product. Read-only, fetched under the merchant's own RLS.
export interface ProductSnapshot {
  id: string;
  sku: string | null;
  title: string;
  description: string | null;
  price: number | null;
  discounted_price: number | null;
  category: string[] | null;
  brand: string | null;
  model: string | null;
  condition: string | null;
  gender: string | null;
  status: string | null;
  is_visible_on_storefront: boolean | null;
  weight_kg: number | null;
  height_cm: number | null;
  width_cm: number | null;
  length_cm: number | null;
  track_inventory: boolean | null;
  stock_quantity: number | null;
  colors: string[] | null;
  sizes: string[] | null;
  flavors: string[] | null;
  has_weight_variants: boolean | null;
  olist_product_id: string | null;
  variantStock: { color: string | null; size: string | null; flavor: string | null; quantity: number }[];
  weightVariants: { label: string; price: number; discounted_price: number | null }[];
  images: string[];
}

export const SNAPSHOT_PRODUCT_COLUMNS =
  'id, sku, title, description, price, discounted_price, category, brand, model, condition, gender, status, ' +
  'is_visible_on_storefront, weight_kg, height_cm, width_cm, length_cm, track_inventory, stock_quantity, ' +
  'colors, sizes, flavors, has_weight_variants, olist_product_id';

type SnapshotProductRow = Omit<ProductSnapshot, 'variantStock' | 'weightVariants' | 'images'>;

const ID_CHUNK = 150;

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

// Attaches variant stock, weight variants and images to already-loaded
// product rows. Shared with bulkImportExport.ts.
export async function attachSnapshotChildren(rows: SnapshotProductRow[]): Promise<ProductSnapshot[]> {
  const byId = new Map<string, ProductSnapshot>();
  for (const r of rows) byId.set(r.id, { ...r, variantStock: [], weightVariants: [], images: [] });

  for (const ids of chunk(Array.from(byId.keys()), ID_CHUNK)) {
    const [stockRes, weightRes, imageRes] = await Promise.all([
      supabase.from('product_variant_stock').select('product_id, color, size, flavor, quantity').in('product_id', ids),
      supabase.from('product_weight_variants').select('product_id, label, price, discounted_price, display_order')
        .in('product_id', ids).order('display_order', { ascending: true }),
      supabase.from('product_images').select('product_id, url, media_type, display_order')
        .in('product_id', ids).order('display_order', { ascending: true }),
    ]);
    if (stockRes.error) throw stockRes.error;
    if (weightRes.error) throw weightRes.error;
    if (imageRes.error) throw imageRes.error;

    for (const s of stockRes.data || []) {
      byId.get(s.product_id)?.variantStock.push({ color: s.color, size: s.size, flavor: s.flavor, quantity: s.quantity ?? 0 });
    }
    for (const w of weightRes.data || []) {
      byId.get(w.product_id)?.weightVariants.push({ label: w.label, price: Number(w.price), discounted_price: w.discounted_price ?? null });
    }
    for (const img of imageRes.data || []) {
      if (img.media_type && img.media_type !== 'image') continue;
      byId.get(img.product_id)?.images.push(img.url);
    }
  }

  return Array.from(byId.values());
}

async function fetchMatches(userId: string, groups: BulkImportGroup[]) {
  const ids = Array.from(new Set(groups.map((g) => g.product_id).filter((v): v is string => !!v)));
  const skus = Array.from(new Set(groups.map((g) => g.sku?.trim()).filter((v): v is string => !!v)));
  const rows: SnapshotProductRow[] = [];
  const seen = new Set<string>();

  const collect = (data: unknown[] | null) => {
    for (const r of (data || []) as SnapshotProductRow[]) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      rows.push(r);
    }
  };

  for (const part of chunk(ids, ID_CHUNK)) {
    const { data, error } = await supabase.from('products').select(SNAPSHOT_PRODUCT_COLUMNS).eq('user_id', userId).in('id', part);
    if (error) throw error;
    collect(data);
  }
  for (const part of chunk(skus, ID_CHUNK)) {
    const { data, error } = await supabase.from('products').select(SNAPSHOT_PRODUCT_COLUMNS).eq('user_id', userId).in('sku', part);
    if (error) throw error;
    collect(data);
  }

  const snapshots = await attachSnapshotChildren(rows);
  const byId = new Map(snapshots.map((s) => [s.id, s]));
  const bySku = new Map(snapshots.filter((s) => s.sku).map((s) => [s.sku!.trim(), s]));
  return { byId, bySku };
}

export type PreviewStatus = 'new' | 'update' | 'unchanged' | 'skipped' | 'error';

export interface PreviewItem {
  group: BulkImportGroup;
  status: PreviewStatus;
  productId: string | null;
  currentTitle: string | null;
  changes: string[];
  warnings: string[];
  message?: string;
}

const brl = (n: number | null | undefined) =>
  n === null || n === undefined ? '—' : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const numEq = (a: number | null | undefined, b: number | null | undefined) =>
  (a ?? null) === null || (b ?? null) === null ? (a ?? null) === (b ?? null) : Math.abs(Number(a) - Number(b)) < 0.005;

const norm = (v: string | null | undefined) => (v ?? '').trim().toLowerCase();

const variantLabel = (v: { color: string | null; size: string | null; flavor: string | null }) =>
  [v.color, v.size, v.flavor].filter(Boolean).join(' / ');

const variantKey = (v: { color: string | null; size: string | null; flavor: string | null }) =>
  `${norm(v.color)}|${norm(v.size)}|${norm(v.flavor)}`;

function sameSet(a: string[] | null | undefined, b: string[] | null | undefined): boolean {
  const sa = new Set((a || []).map(norm));
  const sb = new Set((b || []).map(norm));
  if (sa.size !== sb.size) return false;
  for (const v of sa) if (!sb.has(v)) return false;
  return true;
}

function uniqueNonEmpty(values: (string | null)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    const t = (v ?? '').trim();
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  return out;
}

const FIELD_LABELS: Record<string, string> = {
  title: 'Título', description: 'Descrição', brand: 'Marca', model: 'Modelo', condition: 'Condição',
  gender: 'Gênero', status: 'Status', weight_kg: 'Peso (kg)', height_cm: 'Altura', width_cm: 'Largura',
  length_cm: 'Comprimento', discounted_price: 'Preço promocional',
};

function diffProduct(group: BulkImportGroup, current: ProductSnapshot, updateImages: boolean): { changes: string[]; warnings: string[] } {
  const changes: string[] = [];
  const warnings: string[] = [];
  const clear = new Set(group.clear_fields);

  if (group.title && group.title.trim() !== current.title?.trim()) changes.push(`Título: "${current.title}" → "${group.title}"`);
  if (group.price !== null && !numEq(group.price, current.price)) changes.push(`Preço: ${brl(current.price)} → ${brl(group.price)}`);

  if (clear.has('discounted_price')) {
    if (current.discounted_price !== null) changes.push(`Preço promocional: ${brl(current.discounted_price)} → removido`);
  } else if (group.discounted_price !== null && !numEq(group.discounted_price, current.discounted_price)) {
    changes.push(`Preço promocional: ${brl(current.discounted_price)} → ${brl(group.discounted_price)}`);
  }

  for (const field of ['description', 'brand', 'model', 'gender'] as const) {
    const cur = current[field];
    if (clear.has(field)) {
      if (cur && cur.trim()) changes.push(`${FIELD_LABELS[field]}: apagado`);
    } else if (group[field] !== null && (group[field] ?? '').trim() !== (cur ?? '').trim()) {
      changes.push(field === 'description' ? 'Descrição alterada' : `${FIELD_LABELS[field]}: "${cur ?? ''}" → "${group[field]}"`);
    }
  }
  for (const field of ['condition', 'status'] as const) {
    if (group[field] && norm(group[field]) !== norm(current[field])) {
      changes.push(`${FIELD_LABELS[field]}: ${current[field] ?? '—'} → ${group[field]}`);
    }
  }
  for (const field of ['weight_kg', 'height_cm', 'width_cm', 'length_cm'] as const) {
    if (clear.has(field)) {
      if (current[field] !== null) changes.push(`${FIELD_LABELS[field]}: apagado`);
    } else if (group[field] !== null && !numEq(group[field], current[field])) {
      changes.push(`${FIELD_LABELS[field]}: ${current[field] ?? '—'} → ${group[field]}`);
    }
  }
  if (group.category && !sameSet(group.category, current.category)) {
    changes.push(`Categorias: ${(current.category || []).join('; ') || '—'} → ${group.category.join('; ')}`);
  }
  if (group.is_visible_on_storefront !== null && group.is_visible_on_storefront !== !!current.is_visible_on_storefront) {
    changes.push(group.is_visible_on_storefront ? 'Passa a aparecer na vitrine' : 'Deixa de aparecer na vitrine');
  }
  if (group.track_inventory !== null && group.track_inventory !== !!current.track_inventory) {
    changes.push(group.track_inventory ? 'Passa a controlar estoque' : 'Deixa de controlar estoque');
  }

  if (group.variants.length > 0) {
    const existingByKey = new Map(current.variantStock.map((v) => [variantKey(v), v]));
    const offered = (v: { color: string | null; size: string | null; flavor: string | null }) =>
      (!v.color || (current.colors || []).some((c) => norm(c) === norm(v.color)))
      && (!v.size || (current.sizes || []).some((s) => norm(s) === norm(v.size)))
      && (!v.flavor || (current.flavors || []).some((f) => norm(f) === norm(v.flavor)));

    for (const v of group.variants) {
      const existing = existingByKey.get(variantKey(v));
      if (!existing) {
        changes.push(`Nova variação ${variantLabel(v)} (estoque ${v.quantity ?? 0})`);
      } else {
        if (!offered(existing)) changes.push(`Variação ${variantLabel(v)} volta a ser oferecida`);
        if (v.quantity !== null && Math.max(0, v.quantity) !== existing.quantity) {
          changes.push(`${variantLabel(v)}: estoque ${existing.quantity} → ${Math.max(0, v.quantity)}`);
        }
      }
    }
    const incomingKeys = new Set(group.variants.map(variantKey));
    for (const v of current.variantStock) {
      if (offered(v) && !incomingKeys.has(variantKey(v))) changes.push(`Variação ${variantLabel(v)} deixa de ser oferecida`);
    }
    // colors/sizes/flavors are rewritten from the sheet's combinations
    const colors = uniqueNonEmpty(group.variants.map((v) => v.color));
    const sizes = uniqueNonEmpty(group.variants.map((v) => v.size));
    const flavors = uniqueNonEmpty(group.variants.map((v) => v.flavor));
    if ((!sameSet(colors, current.colors) || !sameSet(sizes, current.sizes) || !sameSet(flavors, current.flavors))
      && !changes.some((c) => c.startsWith('Nova variação') || c.includes('deixa de ser oferecida') || c.includes('volta a ser oferecida'))) {
      changes.push('Lista de cores/tamanhos/sabores atualizada');
    }
  } else if (group.flat_stock_quantity !== null && Math.max(0, group.flat_stock_quantity) !== (current.stock_quantity ?? 0)) {
    changes.push(`Estoque: ${current.stock_quantity ?? 0} → ${Math.max(0, group.flat_stock_quantity)}`);
  }

  if (group.weight_variants.length > 0) {
    const existingByLabel = new Map(current.weightVariants.map((w) => [norm(w.label), w]));
    for (const w of group.weight_variants) {
      const existing = existingByLabel.get(norm(w.label));
      if (!existing) {
        changes.push(`Nova variação de preço ${w.label}: ${brl(w.discounted_price ?? w.price)}`);
        continue;
      }
      if (w.price !== null && !numEq(w.price, existing.price)) {
        changes.push(`${w.label}: preço ${brl(existing.price)} → ${brl(w.price)}`);
      }
      if (w.clear_discounted_price) {
        if (existing.discounted_price !== null) changes.push(`${w.label}: promoção ${brl(existing.discounted_price)} → removida`);
      } else if (w.discounted_price !== null && !numEq(w.discounted_price, existing.discounted_price)) {
        changes.push(`${w.label}: promoção ${brl(existing.discounted_price)} → ${brl(w.discounted_price)}`);
      }
    }
  }

  const imagesDiffer = group.images.length > 0
    && (group.images.length !== current.images.length || group.images.some((u, i) => u !== current.images[i]));
  if (imagesDiffer) {
    if (updateImages) changes.push(`Imagens substituídas (${current.images.length} → ${group.images.length})`);
    else warnings.push('Imagens diferentes das atuais foram ignoradas (ative "Atualizar imagens" para substituí-las)');
  }

  if (current.olist_product_id && changes.some((c) => c.includes('estoque') || c.startsWith('Estoque'))) {
    warnings.push('Produto vinculado ao Olist: a próxima sincronização do ERP pode sobrescrever o estoque');
  }

  return { changes, warnings };
}

// Same rules the edge function enforces server-side (product-bulk-import);
// kept here so the merchant sees them before anything is written.
export function validateForCreate(group: BulkImportGroup): string | null {
  if (!group.title?.trim()) return 'título obrigatório para criar produto novo';
  if (group.weight_variants.length > 0) {
    if (group.weight_variants.some((w) => w.price === null || w.price <= 0)) return 'preco_variacao obrigatório em todas as variações de preço de um produto novo';
    if (group.weight_variants.length < 2) return 'produto novo com variação de preço precisa de pelo menos 2 variações';
    return null;
  }
  if (group.price === null) return 'preço obrigatório para criar produto novo';
  return null;
}

function validateForUpdate(group: BulkImportGroup, current: ProductSnapshot): string | null {
  const hasStockVariants = current.variantStock.length > 0 && ((current.colors?.length || 0) + (current.sizes?.length || 0) + (current.flavors?.length || 0)) > 0;
  if (group.weight_variants.length > 0 && hasStockVariants && !current.has_weight_variants) {
    return 'o produto já tem variações de cor/tamanho/sabor — não é possível adicionar variação de preço pela planilha';
  }
  if (group.variants.length > 0 && current.has_weight_variants) {
    return 'o produto já tem variações de preço — não é possível adicionar cor/tamanho/sabor pela planilha';
  }
  const existingLabels = new Set(current.weightVariants.map((w) => norm(w.label)));
  const newWithoutPrice = group.weight_variants.find((w) => !existingLabels.has(norm(w.label)) && (w.price === null || w.price <= 0));
  if (newWithoutPrice) return `variação de preço nova "${newWithoutPrice.label}" sem preco_variacao`;
  return null;
}

export async function buildImportPreview(
  userId: string,
  groups: BulkImportGroup[],
  mode: BulkImportMode,
  updateImages: boolean
): Promise<PreviewItem[]> {
  const { byId, bySku } = await fetchMatches(userId, groups);

  return groups.map((group): PreviewItem => {
    const base = { group, productId: null, currentTitle: null, changes: [], warnings: [] };
    const byIdMatch = group.product_id ? byId.get(group.product_id) : undefined;
    const bySkuMatch = group.sku ? bySku.get(group.sku.trim()) : undefined;

    if (group.product_id && !byIdMatch) {
      return { ...base, status: 'error', message: 'id não encontrado entre os seus produtos (produto apagado ou de outra loja)' };
    }
    if (byIdMatch && bySkuMatch && byIdMatch.id !== bySkuMatch.id) {
      return { ...base, status: 'error', message: `id e sku apontam para produtos diferentes ("${byIdMatch.title}" e "${bySkuMatch.title}")` };
    }
    // An id match whose sku cell holds a sku already taken by nobody else is
    // a sku rename — fine. If the sku belongs to another product, caught above.
    const match = byIdMatch || bySkuMatch;

    if (!match) {
      if (mode === 'update_only') return { ...base, status: 'skipped', message: 'não encontrado (modo "só atualizar")' };
      const err = validateForCreate(group);
      if (err) return { ...base, status: 'error', message: err };
      const changes = [
        `Preço ${group.weight_variants.length > 0 ? `a partir de ${brl(Math.min(...group.weight_variants.map((w) => w.discounted_price ?? w.price ?? Infinity)))}` : brl(group.price)}`,
        ...(group.variants.length > 0 ? [`${group.variants.length} variações de cor/tamanho/sabor`] : []),
        ...(group.weight_variants.length > 0 ? [`${group.weight_variants.length} variações de preço`] : []),
        ...(group.images.length > 0 ? [`${group.images.length} imagens`] : []),
      ];
      return { ...base, status: 'new', changes, warnings: ['Produtos novos entram ocultos na vitrine até você revisar'] };
    }

    const withMatch = { ...base, productId: match.id, currentTitle: match.title };
    if (mode === 'create_only') return { ...withMatch, status: 'skipped', message: 'já existe (modo "só criar")' };

    const err = validateForUpdate(group, match);
    if (err) return { ...withMatch, status: 'error', message: err };

    const { changes, warnings } = diffProduct(group, match, updateImages);
    if (group.sku && match.sku?.trim() !== group.sku.trim()) changes.unshift(`SKU: ${match.sku || '—'} → ${group.sku}`);
    return { ...withMatch, status: changes.length > 0 ? 'update' : 'unchanged', changes, warnings };
  });
}
