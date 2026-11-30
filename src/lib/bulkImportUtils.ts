export interface BulkImportVariantRow {
  color: string | null;
  size: string | null;
  flavor: string | null;
  quantity: number | null;
}

// A priced weight/measure option (product_weight_variants) — e.g. "500g" at
// R$ 20. Matched to existing rows by label, case-insensitively.
export interface BulkImportWeightVariantRow {
  label: string;
  price: number | null;
  discounted_price: number | null;
  clear_discounted_price: boolean;
}

// Fields a merchant can explicitly blank out on update by typing "-" in the
// cell. A plain empty cell always means "leave as is".
export type BulkImportClearableField =
  | 'discounted_price' | 'description' | 'brand' | 'model' | 'gender'
  | 'weight_kg' | 'height_cm' | 'width_cm' | 'length_cm';

export interface BulkImportGroup {
  grupo_id: string;
  // Exported product UUID — the primary match key, then sku.
  product_id: string | null;
  sku: string | null;
  // title/price are only mandatory when the group ends up creating a product;
  // that's decided after matching (bulkImportPreview.ts / the edge function).
  title: string | null;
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
  track_inventory: boolean | null;
  weight_kg: number | null;
  height_cm: number | null;
  width_cm: number | null;
  length_cm: number | null;
  flat_stock_quantity: number | null;
  images: string[];
  variants: BulkImportVariantRow[];
  weight_variants: BulkImportWeightVariantRow[];
  clear_fields: BulkImportClearableField[];
  sourceRows: number[];
}

export interface BulkImportRowError {
  row: number;
  grupo_id?: string;
  message: string;
}

export interface BulkImportParseResult {
  groups: BulkImportGroup[];
  errors: BulkImportRowError[];
  totalRows: number;
}

// titulo/preco aren't required headers anymore: an update-only sheet can be
// just id/sku + the columns being changed.
const REQUIRED_HEADERS = ['grupo_id'];

export const CLEAR_MARKER = '-';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EXPECTED_HEADERS = [
  'id', 'grupo_id', 'sku', 'titulo', 'descricao', 'categorias', 'marca', 'modelo',
  'condicao', 'genero', 'status', 'visivel_na_vitrine', 'peso_kg', 'altura_cm',
  'largura_cm', 'comprimento_cm', 'controla_estoque', 'preco', 'preco_promocional',
  'cor', 'tamanho', 'sabor', 'estoque_variante',
  'variacao_preco', 'preco_variacao', 'preco_promocional_variacao', 'imagens',
];

// Full state-machine parser over the whole file, not a naive split('\n') —
// a quoted field containing a real newline (e.g. a multi-line description)
// must stay one field, not become a row break.
function parseCsvRows(content: string): string[][] {
  const text = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const len = text.length;

  const pushField = () => { row.push(field); field = ''; };
  const pushRow = () => { pushField(); rows.push(row); row = []; };

  while (i < len) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQuotes = false; i++; continue;
      }
      field += char; i++; continue;
    }
    if (char === '"') { inQuotes = true; i++; continue; }
    if (char === ',') { pushField(); i++; continue; }
    if (char === '\r') {
      if (text[i + 1] === '\n') i++;
      pushRow(); i++; continue;
    }
    if (char === '\n') { pushRow(); i++; continue; }
    field += char; i++;
  }
  if (field.length > 0 || row.length > 0) pushRow();

  return rows.filter((r) => !(r.length === 1 && r[0].trim() === ''));
}

// Accepts "99.90", "99,90" and "1.234,56" (BR thousands+decimal). When both
// separators are present, whichever occurs LAST is the decimal separator —
// the other is a thousands separator and gets stripped entirely.
export function parseBRNumber(raw: string | undefined): number | null {
  const s = (raw || '').trim();
  if (!s) return null;

  let normalized = s;
  const hasComma = s.includes(',');
  const hasDot = s.includes('.');

  if (hasComma && hasDot) {
    normalized = s.lastIndexOf(',') > s.lastIndexOf('.')
      ? s.replace(/\./g, '').replace(',', '.')
      : s.replace(/,/g, '');
  } else if (hasComma) {
    normalized = s.replace(',', '.');
  }

  const n = parseFloat(normalized);
  return isNaN(n) ? null : n;
}

function parseBool(raw: string | undefined): boolean | null {
  const s = (raw || '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'sim') return true;
  if (s === 'nao' || s === 'não') return false;
  return null;
}

function splitSemicolon(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw.split(';').map((s) => s.trim()).filter(Boolean);
}

function splitPipe(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw.split('|').map((s) => s.trim()).filter(Boolean);
}

function blankToNull(raw: string | undefined): string | null {
  const s = (raw || '').trim();
  return s ? s : null;
}

function isClearMarker(raw: string | undefined): boolean {
  return (raw || '').trim() === CLEAR_MARKER;
}

interface RawRow {
  line: number;
  cols: Record<string, string>;
}

export function parseBulkImportCsv(content: string): BulkImportParseResult {
  const rows = parseCsvRows(content);

  if (rows.length < 2) {
    return { groups: [], errors: [{ row: 0, message: 'Arquivo vazio ou sem dados' }], totalRows: 0 };
  }

  const headers = rows[0].map((h) => h.trim().toLowerCase());
  return buildGroupsFromTable(headers, rows.slice(1), 2);
}

const CLEARABLE_TEXT_COLUMNS: [string, BulkImportClearableField][] = [
  ['descricao', 'description'], ['marca', 'brand'], ['modelo', 'model'], ['genero', 'gender'],
];

const CLEARABLE_NUMBER_COLUMNS: [string, BulkImportClearableField][] = [
  ['preco_promocional', 'discounted_price'], ['peso_kg', 'weight_kg'], ['altura_cm', 'height_cm'],
  ['largura_cm', 'width_cm'], ['comprimento_cm', 'length_cm'],
];

// Shared by the CSV parser and the XLSX parser (bulkImportXlsx.ts): both reduce
// their source format down to a plain header row + data rows, then group them
// identically. `startLine` is the 1-indexed row number of the first data row,
// used only to make error messages point back at the right place in the source file.
export function buildGroupsFromTable(
  headers: string[],
  dataRows: string[][],
  startLine: number
): BulkImportParseResult {
  const errors: BulkImportRowError[] = [];

  const missingHeaders = REQUIRED_HEADERS.filter((h) => !headers.includes(h));
  if (missingHeaders.length > 0) {
    return {
      groups: [],
      errors: [{ row: startLine - 1, message: `Colunas obrigatórias ausentes: ${missingHeaders.join(', ')}` }],
      totalRows: 0,
    };
  }

  const headerIndex = new Map<string, number>();
  headers.forEach((h, idx) => { if (EXPECTED_HEADERS.includes(h)) headerIndex.set(h, idx); });

  const rawRows: RawRow[] = [];
  for (let i = 0; i < dataRows.length; i++) {
    const cols: Record<string, string> = {};
    for (const [name, idx] of headerIndex) {
      cols[name] = dataRows[i][idx] ?? '';
    }
    rawRows.push({ line: startLine + i, cols });
  }

  const groupsByKey = new Map<string, RawRow[]>();
  for (const raw of rawRows) {
    const grupoId = raw.cols['grupo_id']?.trim();
    if (!grupoId) {
      errors.push({ row: raw.line, message: 'grupo_id vazio — linha ignorada' });
      continue;
    }
    if (!groupsByKey.has(grupoId)) groupsByKey.set(grupoId, []);
    groupsByKey.get(grupoId)!.push(raw);
  }

  const groups: BulkImportGroup[] = [];
  const skuToGrupoId = new Map<string, string>();
  const productIdToGrupoId = new Map<string, string>();

  for (const [grupoId, groupRows] of groupsByKey) {
    const primary = groupRows[0];
    const title = blankToNull(primary.cols['titulo']);
    const priceRaw = primary.cols['preco'];
    const price = parseBRNumber(priceRaw);

    if (priceRaw?.trim() && price === null) {
      errors.push({ row: primary.line, grupo_id: grupoId, message: `preço inválido: "${priceRaw}"` });
      continue;
    }

    // Product-level columns are authoritative from the first row of the
    // group; later rows are only checked for accidental, non-blank drift.
    const productFields: [string, string][] = [
      ['id', primary.cols['id'] || ''], ['sku', primary.cols['sku'] || ''],
      ['titulo', title || ''], ['preco', priceRaw || ''], ['descricao', primary.cols['descricao'] || ''],
      ['marca', primary.cols['marca'] || ''], ['modelo', primary.cols['modelo'] || ''],
      ['categorias', primary.cols['categorias'] || ''],
    ];
    for (let i = 1; i < groupRows.length; i++) {
      const row = groupRows[i];
      for (const [field, primaryValue] of productFields) {
        const rowValue = (row.cols[field] || '').trim();
        if (rowValue && rowValue !== primaryValue.trim()) {
          errors.push({
            row: row.line,
            grupo_id: grupoId,
            message: `"${field}" diverge do restante do grupo (usando o valor da primeira linha) — corrija ou deixe em branco`,
          });
        }
      }
    }

    const productId = blankToNull(primary.cols['id']);
    if (productId) {
      if (!UUID_RE.test(productId)) {
        errors.push({ row: primary.line, grupo_id: grupoId, message: `id inválido: "${productId}" — use o id exportado ou deixe em branco` });
        continue;
      }
      const existingGrupoId = productIdToGrupoId.get(productId.toLowerCase());
      if (existingGrupoId && existingGrupoId !== grupoId) {
        errors.push({ row: primary.line, grupo_id: grupoId, message: `id repetido (também usado no grupo ${existingGrupoId})` });
        continue;
      }
      productIdToGrupoId.set(productId.toLowerCase(), grupoId);
    }

    const sku = blankToNull(primary.cols['sku']);
    if (sku) {
      const existingGrupoId = skuToGrupoId.get(sku.toLowerCase());
      if (existingGrupoId && existingGrupoId !== grupoId) {
        errors.push({ row: primary.line, grupo_id: grupoId, message: `sku "${sku}" duplicado (também usado no grupo ${existingGrupoId})` });
        continue;
      }
      skuToGrupoId.set(sku.toLowerCase(), grupoId);
    }

    const variants: BulkImportVariantRow[] = [];
    const weightVariants: BulkImportWeightVariantRow[] = [];
    const seenVariantKeys = new Set<string>();
    const seenWeightLabels = new Set<string>();
    let flatStockQuantity: number | null = null;
    let groupFailed = false;

    const rowHasStockVariant = (r: RawRow) => !!(r.cols['cor']?.trim() || r.cols['tamanho']?.trim() || r.cols['sabor']?.trim());
    const rowHasWeightVariant = (r: RawRow) => !!r.cols['variacao_preco']?.trim();
    const groupHasStockVariants = groupRows.some(rowHasStockVariant);
    const groupHasWeightVariants = groupRows.some(rowHasWeightVariant);

    if (groupHasStockVariants && groupHasWeightVariants) {
      errors.push({
        row: primary.line,
        grupo_id: grupoId,
        message: 'o mesmo produto não pode misturar cor/tamanho/sabor com variacao_preco — use um tipo de variação por produto',
      });
      continue;
    }

    for (const row of groupRows) {
      const quantityRaw = row.cols['estoque_variante'];
      const quantity = quantityRaw?.trim() ? parseBRNumber(quantityRaw) : null;

      if (quantityRaw?.trim() && quantity === null) {
        errors.push({ row: row.line, grupo_id: grupoId, message: `estoque_variante inválido: "${quantityRaw}"` });
      }

      if (rowHasWeightVariant(row)) {
        const label = row.cols['variacao_preco'].trim();
        const labelKey = label.toLowerCase();
        if (seenWeightLabels.has(labelKey)) {
          errors.push({ row: row.line, grupo_id: grupoId, message: `variacao_preco "${label}" repetida no grupo — ignorada` });
          continue;
        }
        const variantPriceRaw = row.cols['preco_variacao'];
        const variantPrice = parseBRNumber(variantPriceRaw);
        if (variantPriceRaw?.trim() && variantPrice === null) {
          errors.push({ row: row.line, grupo_id: grupoId, message: `preco_variacao inválido: "${variantPriceRaw}"` });
          groupFailed = true;
          break;
        }
        const variantPromoRaw = row.cols['preco_promocional_variacao'];
        const clearPromo = isClearMarker(variantPromoRaw);
        const variantPromo = clearPromo ? null : parseBRNumber(variantPromoRaw);
        if (!clearPromo && variantPromoRaw?.trim() && variantPromo === null) {
          errors.push({ row: row.line, grupo_id: grupoId, message: `preco_promocional_variacao inválido: "${variantPromoRaw}"` });
          groupFailed = true;
          break;
        }
        if (quantity !== null) {
          errors.push({ row: row.line, grupo_id: grupoId, message: 'estoque_variante não se aplica a variacao_preco — ignorado' });
        }
        seenWeightLabels.add(labelKey);
        weightVariants.push({ label, price: variantPrice, discounted_price: variantPromo, clear_discounted_price: clearPromo });
        continue;
      }

      const color = blankToNull(row.cols['cor']);
      const size = blankToNull(row.cols['tamanho']);
      const flavor = blankToNull(row.cols['sabor']);

      if (!color && !size && !flavor) {
        if (groupRows.length > 1 && (groupHasStockVariants || groupHasWeightVariants)) {
          if (row !== primary) {
            errors.push({ row: row.line, grupo_id: grupoId, message: 'linha sem variação dentro de um grupo com variações — ignorada' });
          }
          continue;
        }
        // single-row, non-variant product
        if (quantity !== null) flatStockQuantity = quantity;
        continue;
      }

      const key = `${(color || '').toLowerCase()}|${(size || '').toLowerCase()}|${(flavor || '').toLowerCase()}`;
      if (seenVariantKeys.has(key)) {
        errors.push({ row: row.line, grupo_id: grupoId, message: 'combinação cor/tamanho/sabor repetida no grupo — ignorada' });
        continue;
      }
      seenVariantKeys.add(key);
      variants.push({ color, size, flavor, quantity });
    }

    if (groupFailed) continue;

    const rawImageUrls = splitPipe(primary.cols['imagens']);
    const images: string[] = [];
    for (const url of rawImageUrls) {
      if (/^https?:\/\//i.test(url)) {
        images.push(url);
      } else {
        errors.push({ row: primary.line, grupo_id: grupoId, message: `URL de imagem ignorada (precisa começar com http/https): "${url}"` });
      }
    }

    const clearFields: BulkImportClearableField[] = [];
    const textValue = (col: string, field: BulkImportClearableField): string | null => {
      if (isClearMarker(primary.cols[col])) { clearFields.push(field); return null; }
      return blankToNull(primary.cols[col]);
    };
    const numberValue = (col: string, field: BulkImportClearableField): number | null => {
      const raw = primary.cols[col];
      if (isClearMarker(raw)) { clearFields.push(field); return null; }
      const n = parseBRNumber(raw);
      if (raw?.trim() && n === null) {
        errors.push({ row: primary.line, grupo_id: grupoId, message: `${col} inválido: "${raw}" — ignorado` });
      }
      return n;
    };

    const textValues = Object.fromEntries(CLEARABLE_TEXT_COLUMNS.map(([col, field]) => [field, textValue(col, field)]));
    const numberValues = Object.fromEntries(CLEARABLE_NUMBER_COLUMNS.map(([col, field]) => [field, numberValue(col, field)]));
    const categories = splitSemicolon(primary.cols['categorias']);

    groups.push({
      grupo_id: grupoId,
      product_id: productId ? productId.toLowerCase() : null,
      sku,
      title,
      description: textValues.description,
      price,
      discounted_price: numberValues.discounted_price,
      category: categories.length > 0 ? categories : null,
      brand: textValues.brand,
      model: textValues.model,
      condition: blankToNull(primary.cols['condicao']),
      gender: textValues.gender,
      status: blankToNull(primary.cols['status']),
      is_visible_on_storefront: parseBool(primary.cols['visivel_na_vitrine']),
      track_inventory: parseBool(primary.cols['controla_estoque']),
      weight_kg: numberValues.weight_kg,
      height_cm: numberValues.height_cm,
      width_cm: numberValues.width_cm,
      length_cm: numberValues.length_cm,
      flat_stock_quantity: flatStockQuantity,
      images,
      variants,
      weight_variants: weightVariants,
      clear_fields: clearFields,
      sourceRows: groupRows.map((r) => r.line),
    });
  }

  return { groups, errors, totalRows: rawRows.length };
}

export const BULK_IMPORT_BATCH_SIZE = 10;

export function chunkGroups(groups: BulkImportGroup[], size: number = BULK_IMPORT_BATCH_SIZE): BulkImportGroup[][] {
  const chunks: BulkImportGroup[][] = [];
  for (let i = 0; i < groups.length; i += size) {
    chunks.push(groups.slice(i, i + size));
  }
  return chunks;
}
