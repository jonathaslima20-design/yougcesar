// Telas de acesso do comprador vivem dentro da loja (/:slug/conta/entrar ...),
// com a marca da loja. As rotas antigas /conta/entrar?loja=... continuam
// funcionando (mesmas páginas), mas todo link novo deve usar estes helpers.
function withFrom(path: string, from?: string): string {
  return from ? `${path}?from=${encodeURIComponent(from)}` : path;
}

export function buyerLoginPath(slug: string, from?: string): string {
  return withFrom(`/${slug}/conta/entrar`, from);
}

export function buyerRegisterPath(slug: string, from?: string): string {
  return withFrom(`/${slug}/conta/cadastro`, from);
}

export function buyerForgotPasswordPath(slug: string, from?: string): string {
  return withFrom(`/${slug}/conta/recuperar-senha`, from);
}
