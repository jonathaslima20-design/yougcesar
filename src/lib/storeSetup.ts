import { supabase } from '@/lib/supabase';
import { DEFAULT_APPEARANCE, type StorefrontAppearance, type StorefrontThemeId } from '@/lib/appearanceDefaults';
import { deriveColorsFromBase, getContrastTextColor } from '@/utils/colorUtils';

/**
 * Helpers for the store setup wizard (/dashboard/criar-vitrine): store link,
 * segment suggestions, ready-made covers, automatic cover crops, a color taken
 * from the logo, and saving that color through the existing appearance system.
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
  /** Ready-made covers: two-color gradients drawn on a canvas, no stock photos. */
  covers: [string, string][];
}

export const STORE_SEGMENTS: StoreSegment[] = [
  {
    id: 'moda', label: 'Moda',
    bios: ['Moda feminina com entrega para todo o Brasil.', 'Peças novas toda semana. Peça pelo WhatsApp.', 'Roupas com caimento perfeito e preço justo.'],
    categories: ['Vestidos', 'Blusas', 'Calças', 'Conjuntos'],
    covers: [['#e8d9cf', '#a77b6b'], ['#f3efe8', '#cdbda4'], ['#1f2326', '#4f5a5e'], ['#f6dfe4', '#d9a0ad']],
  },
  {
    id: 'acessorios', label: 'Acessórios',
    bios: ['Semijoias com garantia. Enviamos para todo o Brasil.', 'Acessórios que completam o seu look.', 'Peças exclusivas a pronta entrega.'],
    categories: ['Colares', 'Brincos', 'Anéis', 'Pulseiras'],
    covers: [['#ead6cc', '#8f5a55'], ['#f4efe6', '#d9cbb3'], ['#1f2a2e', '#47595c'], ['#fbe3e8', '#e7a9b8']],
  },
  {
    id: 'beleza', label: 'Beleza',
    bios: ['Cosméticos originais com envio rápido.', 'Cuidado com a pele e o cabelo, do jeito certo.', 'Maquiagem e skincare das melhores marcas.'],
    categories: ['Skincare', 'Maquiagem', 'Cabelos', 'Perfumes'],
    covers: [['#f7e4e1', '#d69a92'], ['#eef1ea', '#b7c4ad'], ['#f4ece4', '#c9a98f'], ['#2a2226', '#6b4b58']],
  },
  {
    id: 'casa', label: 'Casa e decoração',
    bios: ['Deixe sua casa com a sua cara.', 'Decoração e utilidades com entrega para todo o Brasil.', 'Itens selecionados para cada cantinho da casa.'],
    categories: ['Decoração', 'Cozinha', 'Cama e banho', 'Organização'],
    covers: [['#ece6dc', '#b9a68a'], ['#e3ebe6', '#93ad9f'], ['#f2eee9', '#cfc2b2'], ['#24282a', '#5b6266']],
  },
  {
    id: 'alimentos', label: 'Alimentos',
    bios: ['Feito com carinho, entregue fresquinho.', 'Encomendas pelo WhatsApp. Entregamos na sua região.', 'Sabor caseiro para o seu dia a dia.'],
    categories: ['Doces', 'Salgados', 'Bebidas', 'Kits'],
    covers: [['#f6e7d4', '#d89b5b'], ['#f1e9df', '#b98c6a'], ['#eef2e6', '#a7b98b'], ['#2b211c', '#6e4b38']],
  },
  {
    id: 'eletronicos', label: 'Eletrônicos',
    bios: ['Eletrônicos e acessórios com garantia.', 'Tecnologia com o melhor preço e envio rápido.', 'Produtos originais e suporte de verdade.'],
    categories: ['Celulares', 'Fones', 'Acessórios', 'Informática'],
    covers: [['#1d232b', '#3e5165'], ['#e6ebf1', '#9fb1c6'], ['#14181c', '#2f3a44'], ['#eef0f2', '#b8c0c8']],
  },
  {
    id: 'outros', label: 'Outro',
    bios: ['Confira nossos produtos e peça pelo WhatsApp.', 'Qualidade e atendimento de perto.', 'Novidades toda semana. Fale com a gente.'],
    categories: ['Destaques', 'Novidades', 'Mais vendidos', 'Promoções'],
    covers: [['#ecebe7', '#b5b1a7'], ['#e7ecef', '#a4b3bd'], ['#f3ece4', '#c7ab90'], ['#202224', '#4c5054']],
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

function drawReadyCover(ctx: CanvasRenderingContext2D, w: number, h: number, [from, to]: [string, string]) {
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, from);
  g.addColorStop(1, to);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Soft light and two thin arcs: texture without competing with the logo on top.
  const r = Math.max(w, h);
  const glow = ctx.createRadialGradient(w * 0.25, h * 0.2, 0, w * 0.25, h * 0.2, r * 0.6);
  glow.addColorStop(0, 'rgba(255,255,255,0.35)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = Math.max(2, Math.round(Math.min(w, h) * 0.004));
  ctx.beginPath();
  ctx.arc(w * 0.78, h * 0.35, Math.min(w, h) * 0.42, Math.PI * 0.6, Math.PI * 1.9);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(w * 0.78, h * 0.35, Math.min(w, h) * 0.3, Math.PI * 0.8, Math.PI * 2.1);
  ctx.stroke();
}

export async function renderReadyCover(colors: [string, string]): Promise<{ mobile: Blob; desktop: Blob }> {
  const make = async ({ width, height }: { width: number; height: number }) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    drawReadyCover(canvas.getContext('2d')!, width, height, colors);
    return canvasToBlob(canvas);
  };
  return { mobile: await make(COVER_MOBILE), desktop: await make(COVER_DESKTOP) };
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

export const PRESET_COLORS = ['#0f172a', '#1f5f4a', '#b4532a', '#2f4f8f', '#7a2e4a'];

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
 * Sets the store's main color (buttons, prices, badges) on the active theme's
 * appearance row, deriving the dependent colors the same way the full editor does.
 * `null` goes back to the theme's default colors.
 */
export async function saveStoreColor(userId: string, themeId: StorefrontThemeId, color: string | null): Promise<boolean> {
  const { data: existing, error: fetchError } = await supabase
    .from('storefront_appearance')
    .select('*')
    .eq('user_id', userId)
    .eq('theme_id', themeId)
    .maybeSingle();
  if (fetchError) return false;

  const base: StorefrontAppearance = { ...DEFAULT_APPEARANCE, theme_id: themeId, ...(existing as StorefrontAppearance | null) };
  const button = color || DEFAULT_APPEARANCE.button_bg_color;
  const accent = color || DEFAULT_APPEARANCE.accent_color;
  const next: Partial<StorefrontAppearance> = {
    button_bg_color: button,
    button_text_color: color ? getContrastTextColor(button) : DEFAULT_APPEARANCE.button_text_color,
    accent_color: accent,
    ...deriveColorsFromBase(base.bg_color, base.text_color, button, accent, base.border_color),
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
  const payload: Record<string, unknown> = { ...base, ...next, user_id: userId, theme_id: themeId, updated_at: now };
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
