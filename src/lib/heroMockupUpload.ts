import { supabase } from '@/lib/supabase';
import { heroThumbPath, makeHeroThumb } from '@/lib/heroImage';

async function compressForMockup(file: File): Promise<File> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(url);
      const maxWidth = 800;
      const maxHeight = 800;
      let { width, height } = img;

      if (width > maxWidth || height > maxHeight) {
        const ratio = Math.min(maxWidth / width, maxHeight / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) { reject(new Error('No canvas context')); return; }

      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob) { reject(new Error('Compression failed')); return; }
          resolve(new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), { type: 'image/jpeg' }));
        },
        'image/jpeg',
        0.80
      );
    };

    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Failed to load image')); };
    img.src = url;
  });
}

export async function uploadHeroMockupImage(file: File, screenId: string): Promise<string> {
  const compressed = await compressForMockup(file);
  const timestamp = Date.now();
  const random = Math.random().toString(36).substring(2, 8);
  const filePath = `landing-hero/${screenId}/${timestamp}-${random}.jpg`;

  const { error } = await supabase.storage
    .from('public')
    .upload(filePath, compressed, { cacheControl: '3600', upsert: false });

  if (error) throw new Error(`Upload failed: ${error.message}`);

  const { data } = supabase.storage.from('public').getPublicUrl(filePath);

  // Versão leve usada no topo da home (src/lib/heroImage.ts). Se falhar, a
  // home volta sozinha para a original; não impede o envio.
  try {
    await uploadHeroThumb(compressed, data.publicUrl);
  } catch (err) {
    console.warn('Versão leve do mockup não gerada:', err);
  }

  return data.publicUrl;
}

async function uploadHeroThumb(source: Blob, originalUrl: string): Promise<void> {
  const path = heroThumbPath(originalUrl);
  if (!path) return;
  const thumb = await makeHeroThumb(source);
  const { error } = await supabase.storage
    .from('public')
    .upload(path, thumb, { cacheControl: '3600', upsert: true, contentType: thumb.type });
  if (error) throw new Error(error.message);
}

/**
 * Gera a versão leve de imagens que já existiam antes dela (ou que falharam).
 * Roda no navegador do admin, com a sessão dele. Pula as que já têm versão leve.
 */
export async function generateMissingHeroThumbs(
  urls: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ created: number; skipped: number; failed: string[] }> {
  const unique = [...new Set(urls)].filter((u) => heroThumbPath(u));
  let created = 0;
  let skipped = 0;
  const failed: string[] = [];
  for (let i = 0; i < unique.length; i++) {
    const url = unique[i];
    try {
      const path = heroThumbPath(url)!;
      const exists = await fetch(supabase.storage.from('public').getPublicUrl(path).data.publicUrl, { method: 'HEAD', cache: 'no-store' });
      if (exists.ok) {
        skipped++;
      } else {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        await uploadHeroThumb(await res.blob(), url);
        created++;
      }
    } catch {
      failed.push(url);
    }
    onProgress?.(i + 1, unique.length);
  }
  return { created, skipped, failed };
}

/** Todas as URLs de imagem dentro das configs dos mockups. */
export function collectHeroImageUrls(configs: unknown[]): string[] {
  const out: string[] = [];
  const re = /https:\/\/[^"\s]+\.(?:jpe?g|png|webp)/gi;
  for (const c of configs) {
    const found = JSON.stringify(c ?? {}).match(re);
    if (found) out.push(...found);
  }
  return out;
}

export async function deleteHeroMockupImage(url: string): Promise<void> {
  const bucket = supabase.storage.from('public');
  const baseUrl = bucket.getPublicUrl('').data.publicUrl;
  const path = url.replace(baseUrl, '').replace(/^\//, '');
  if (path.startsWith('landing-hero/')) {
    const thumb = heroThumbPath(url);
    await bucket.remove(thumb ? [path, thumb] : [path]);
  }
}
