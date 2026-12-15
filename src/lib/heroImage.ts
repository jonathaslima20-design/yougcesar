// Versões leves das imagens dos mockups do topo da home.
//
// As originais (landing-hero/<pasta>/<arquivo>.jpg, até 800 px) aparecem em
// miniaturas de 26 a 230 px. A versão leve fica ao lado, em
// landing-hero/w540/<pasta>/<arquivo>.webp, com no máximo 540 px de largura:
// o dobro do maior tamanho exibido, para continuar nítida em tela de alta
// resolução. São arquivos gerados uma vez, no navegador de quem envia (admin),
// e nunca pelo redimensionamento do Supabase (ver o incidente de custo de 2026-10).

const MARKER = '/storage/v1/object/public/public/landing-hero/';
export const HERO_THUMB_DIR = 'w540';
const THUMB_MAX_W = 540;
const THUMB_MAX_H = 960;

/** Caminho no bucket "public" da versão leve, ou null se a URL não é de landing-hero. */
export function heroThumbPath(url: string | null | undefined): string | null {
  if (!url) return null;
  const i = url.indexOf(MARKER);
  if (i === -1) return null;
  const rest = url.slice(i + MARKER.length).split('?')[0];
  if (!rest || rest.startsWith(`${HERO_THUMB_DIR}/`)) return null;
  return `landing-hero/${HERO_THUMB_DIR}/${rest.replace(/\.[a-z0-9]+$/i, '')}.webp`;
}

/** URL pública da versão leve, ou null se não se aplica. */
export function heroThumbUrl(url: string | null | undefined): string | null {
  const path = heroThumbPath(url);
  if (!path || !url) return null;
  const base = url.slice(0, url.indexOf(MARKER) + '/storage/v1/object/public/public/'.length);
  return base + path;
}

/** Gera a versão leve (WebP; JPEG se o navegador não gerar WebP). */
export async function makeHeroThumb(source: Blob): Promise<Blob> {
  const bitmapUrl = URL.createObjectURL(source);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Falha ao ler a imagem'));
      el.src = bitmapUrl;
    });
    const ratio = Math.min(1, THUMB_MAX_W / img.naturalWidth, THUMB_MAX_H / img.naturalHeight);
    const w = Math.max(1, Math.round(img.naturalWidth * ratio));
    const h = Math.max(1, Math.round(img.naturalHeight * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Sem canvas');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    const toBlob = (type: string, q: number) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, q));
    const webp = await toBlob('image/webp', 0.8);
    if (webp && webp.type === 'image/webp') return webp;
    const jpg = await toBlob('image/jpeg', 0.78);
    if (!jpg) throw new Error('Falha ao gerar a versão leve');
    return jpg;
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}
