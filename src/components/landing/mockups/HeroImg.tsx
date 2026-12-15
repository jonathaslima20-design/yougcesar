import { useState, type ImgHTMLAttributes } from 'react';
import { heroThumbUrl } from '@/lib/heroImage';

// <img> dos mockups do topo da home: usa a versão leve (landing-hero/w540/...)
// e, se ela não existir, volta para a original sem quebrar a imagem.
export function HeroImg({ src, ...rest }: ImgHTMLAttributes<HTMLImageElement> & { src?: string | null }) {
  const thumb = heroThumbUrl(src);
  // Guarda qual src falhou, para uma troca de imagem (editor do admin) tentar de novo.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const useThumb = !!thumb && failedSrc !== src;
  return (
    <img
      {...rest}
      src={useThumb ? thumb! : (src || undefined)}
      decoding="async"
      onError={useThumb ? () => setFailedSrc(src ?? null) : rest.onError}
    />
  );
}
