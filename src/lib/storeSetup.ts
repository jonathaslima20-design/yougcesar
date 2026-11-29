import { supabase } from '@/lib/supabase';
import { DEFAULT_APPEARANCE, type StorefrontAppearance, type StorefrontThemeId } from '@/lib/appearanceDefaults';
import { deriveColorsFromBase, getContrastTextColor } from '@/utils/colorUtils';

/**
 * Helpers for the store setup wizard (/dashboard/criar-vitrine): store link,
 * segment suggestions, automatic cover crops, a color taken from the logo, and
 * storefront color schemes saved through the existing appearance system.
 */

export const SETUP_WIZARD_STEP = 'setup_wizard';

// ─── Store link ───────────────────────────────────────────────────────────────

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 50);
}

// First path segments the app itself uses: a store with one of these as its link
// would be unreachable (or would shadow an app page).
const RESERVED_SLUGS = new Set([
  'dashboard', 'admin', 'login', 'register', 'cadastro', 'planos', 'conta', 'help', 'ajuda', 'blog',
  'parceiros', 'partners', 'afiliado', 'completar-cadastro', 'reset-password', 'excluir-minha-conta',
  'privacidade', 'termos', 'cookies', 'api', 'assets', 'static', 'public', 'www', 'vitrineturbo',
]);

export type SlugCheck = 'ok' | 'invalid' | 'reserved' | 'taken';

export async function checkSlug(slug: string, userId: string): Promise<SlugCheck> {
  if (slug.length < 2 || slug.length > 50 || !/^[a-z0-9-]+$/.test(slug)) return 'invalid';
  if (RESERVED_SLUGS.has(slug)) return 'reserved';
  const { data, error } = await supabase.from('users').select('id').eq('slug', slug).maybeSingle();
  if (error) throw error;
  if (data && data.id !== userId) return 'taken';
  return 'ok';
}

// ─── Segments ─────────────────────────────────────────────────────────────────

export interface StoreSegment {
  id: string;
  label: string;
  bios: string[];
  categories: string[];
}

export const STORE_SEGMENTS: StoreSegment[] = [
  {
    id: 'moda', label: 'Moda',
    bios: ['Moda feminina com entrega para todo o Brasil.', 'Peças novas toda semana. Peça pelo WhatsApp.', 'Roupas com caimento perfeito e preço justo.'],
    categories: ['Vestidos', 'Blusas', 'Calças', 'Conjuntos'],
  },
  {
    id: 'acessorios', label: 'Acessórios',
    bios: ['Semijoias com garantia. Enviamos para todo o Brasil.', 'Acessórios que completam o seu look.', 'Peças exclusivas a pronta entrega.'],
    categories: ['Colares', 'Brincos', 'Anéis', 'Pulseiras'],
  },
  {
    id: 'beleza', label: 'Beleza',
    bios: ['Cosméticos originais com envio rápido.', 'Cuidado com a pele e o cabelo, do jeito certo.', 'Maquiagem e skincare das melhores marcas.'],
    categories: ['Skincare', 'Maquiagem', 'Cabelos', 'Perfumes'],
  },
  {
    id: 'casa', label: 'Casa e decoração',
    bios: ['Deixe sua casa com a sua cara.', 'Decoração e utilidades com entrega para todo o Brasil.', 'Itens selecionados para cada cantinho da casa.'],
    categories: ['Decoração', 'Cozinha', 'Cama e banho', 'Organização'],
  },
  {
    id: 'alimentos', label: 'Alimentos',
    bios: ['Feito com carinho, entregue fresquinho.', 'Encomendas pelo WhatsApp. Entregamos na sua região.', 'Sabor caseiro para o seu dia a dia.'],
    categories: ['Doces', 'Salgados', 'Bebidas', 'Kits'],
  },
  {
    id: 'eletronicos', label: 'Eletrônicos',
    bios: ['Eletrônicos e acessórios com garantia.', 'Tecnologia com o melhor preço e envio rápido.', 'Produtos originais e suporte de verdade.'],
    categories: ['Celulares', 'Fones', 'Acessórios', 'Informática'],
  },
  {
    id: 'outros', label: 'Outro',
    bios: ['Confira nossos produtos e peça pelo WhatsApp.', 'Qualidade e atendimento de perto.', 'Novidades toda semana. Fale com a gente.'],
    categories: ['Destaques', 'Novidades', 'Mais vendidos', 'Promoções'],
  },
];

export function getSegment(id: string | null | undefined): StoreSegment {
  return STORE_SEGMENTS.find((s) => s.id === id) || STORE_SEGMENTS[STORE_SEGMENTS.length - 1];
}

// ─── Covers ───────────────────────────────────────────────────────────────────

export const COVER_MOBILE = { width: 960, height: 860 };
export const COVER_DESKTOP = { width: 1530, height: 465 };

function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/jpeg', quality = 0.88): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Falha ao gerar imagem'))), type, quality);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível abrir a imagem'));
    img.src = src;
  });
}

/** Center-crops one photo into both cover formats (phone 960×860, computer 1530×465). */
export async function cropPhotoToCovers(file: File): Promise<{ mobile: Blob; desktop: Blob }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const crop = async ({ width, height }: { width: number; height: number }) => {
      const target = width / height;
      const source = img.naturalWidth / img.naturalHeight;
      let sw = img.naturalWidth;
      let sh = img.naturalHeight;
      if (source > target) sw = sh * target;
      else sh = sw / target;
      const sx = (img.naturalWidth - sw) / 2;
      const sy = (img.naturalHeight - sh) / 2;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d')!.drawImage(img, sx, sy, sw, sh, 0, 0, width, height);
      return canvasToBlob(canvas);
    };
    return { mobile: await crop(COVER_MOBILE), desktop: await crop(COVER_DESKTOP) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ─── Colors ───────────────────────────────────────────────────────────────────

/**
 * Simple storefront color schemes for the wizard: page background, text, buttons
 * and prices, plus the header/footer bands. Each one is a complete, readable
 * combination, so picking any of them can't produce an illegible vitrine.
 */
export interface StorePalette {
  id: string;
  label: string;
  bg: string;
  text: string;
  button: string;
  border: string;
  /** Header, menu, top bar and footer band. */
  band: string;
}

export const STORE_PALETTES: StorePalette[] = [
  { id: 'classico', label: 'Clássico', bg: '#ffffff', text: '#0a0a0a', button: '#0f172a', border: '#e4e4e7', band: '#171717' },
  { id: 'areia', label: 'Areia', bg: '#faf6f0', text: '#2b2118', button: '#8a5a3c', border: '#eadfd2', band: '#2b2118' },
  { id: 'rose', label: 'Rosé', bg: '#fdf7f8', text: '#2a1a1f', button: '#a8466a', border: '#f0dde3', band: '#3a1f2a' },
  { id: 'verde', label: 'Verde', bg: '#f6faf7', text: '#14261c', button: '#1f6b4a', border: '#dbe8df', band: '#14261c' },
  { id: 'azul', label: 'Azul', bg: '#f5f8fc', text: '#0f1d33', button: '#2457a6', border: '#dbe4f0', band: '#0f1d33' },
  { id: 'noite', label: 'Noite', bg: '#111113', text: '#f4f4f5', button: '#f4f4f5', border: '#2a2a2e', band: '#000000' },
];

/** "Da sua logo": the classic scheme with buttons and prices in the logo's color. */
export function logoPalette(color: string): StorePalette {
  return { ...STORE_PALETTES[0], id: 'logo', label: 'Da sua logo', button: color };
}

function toHex(r: number, g: number, b: number) {
  return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
}

/**
 * Most saturated common color of a logo, for the first color suggestion. Ignores
 * near-white, near-black and transparent pixels; returns null for a logo that is
 * only black/white/gray (the default dark theme already fits those).
 */
export async function dominantLogoColor(src: string): Promise<string | null> {
  try {
    const img = await loadImage(src);
    const size = 48;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);
    const buckets = new Map<string, { r: number; g: number; b: number; n: number; sat: number }>();
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
      if (a < 128) continue;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      if (max > 235 && min > 235) continue;
      if (max < 25) continue;
      const sat = max === 0 ? 0 : (max - min) / max;
      if (sat < 0.25) continue;
      const key = `${r >> 4}-${g >> 4}-${b >> 4}`;
      const bucket = buckets.get(key) || { r: 0, g: 0, b: 0, n: 0, sat: 0 };
      bucket.r += r; bucket.g += g; bucket.b += b; bucket.n += 1; bucket.sat += sat;
      buckets.set(key, bucket);
    }
    let best: { r: number; g: number; b: number; n: number; sat: number } | null = null;
    for (const bucket of buckets.values()) {
      if (!best || bucket.n * (bucket.sat / bucket.n) > best.n * (best.sat / best.n)) best = bucket;
    }
    if (!best || best.n < 8) return null;
    return toHex(best.r / best.n, best.g / best.n, best.b / best.n);
  } catch {
    return null;
  }
}

/**
 * Applies a color scheme to the active theme's appearance row, deriving the
 * dependent colors (cards, muted text, badges) the same way the full editor does.
 * Fonts, radii and everything else in the row stay as they are.
 */
export async function saveStorePalette(userId: string, themeId: StorefrontThemeId, palette: StorePalette): Promise<boolean> {
  const { data: existing, error: fetchError } = await supabase
    .from('storefront_appearance')
    .select('*')
    .eq('user_id', userId)
    .eq('theme_id', themeId)
    .maybeSingle();
  if (fetchError) return false;

  const bandText = getContrastTextColor(palette.band);
  const next: Partial<StorefrontAppearance> = {
    bg_color: palette.bg,
    text_color: palette.text,
    icon_color: palette.text,
    button_bg_color: palette.button,
    button_text_color: getContrastTextColor(palette.button),
    accent_color: palette.button,
    // border_color comes from deriveColorsFromBase below (same value).
    header_bg_color: palette.band,
    header_text_color: bandText,
    nav_bg_color: palette.band,
    nav_text_color: bandText,
    topbar_bg_color: palette.band,
    topbar_text_color: bandText,
    footer_bg_color: palette.band,
    footer_text_color: bandText,
    ...deriveColorsFromBase(palette.bg, palette.text, palette.button, palette.button, palette.border),
  };

  const now = new Date().toISOString();
  if (existing) {
    const { error } = await supabase
      .from('storefront_appearance')
      .update({ ...next, updated_at: now })
      .eq('user_id', userId)
      .eq('theme_id', themeId);
    return !error;
  }
  const payload: Record<string, unknown> = { ...DEFAULT_APPEARANCE, theme_id: themeId, ...next, user_id: userId, updated_at: now };
  delete payload.id;
  const { error } = await supabase.from('storefront_appearance').insert(payload);
  return !error;
}

// ─── Finish ───────────────────────────────────────────────────────────────────

/**
 * Marks the wizard as done and the store as "ready": the welcome-offer countdown
 * starts from storefront_ready_at (a DB trigger only lets it be set once, to now()).
 */
export async function markStoreReady(userId: string, completedSteps: string[]): Promise<void> {
  const steps = completedSteps.includes(SETUP_WIZARD_STEP) ? completedSteps : [...completedSteps, SETUP_WIZARD_STEP];
  const { error } = await supabase
    .from('users')
    .update({ onboarding_completed_steps: steps, storefront_ready_at: new Date().toISOString() })
    .eq('id', userId);
  if (error) {
    // storefront_ready_at may not exist yet if its migration hasn't been applied:
    // still record the wizard as done so the merchant isn't sent back to it.
    await supabase.from('users').update({ onboarding_completed_steps: steps }).eq('id', userId);
  }
}

/** "Fazer depois": leave the wizard without marking the store ready. */
export async function skipSetupWizard(userId: string, completedSteps: string[]): Promise<void> {
  if (completedSteps.includes(SETUP_WIZARD_STEP)) return;
  await supabase
    .from('users')
    .update({ onboarding_completed_steps: [...completedSteps, SETUP_WIZARD_STEP] })
    .eq('id', userId);
}
