// Topo da home pronto no index.html (#vt-prehero): aparece antes do JavaScript
// carregar e precisa sair assim que o React mostrar a página de verdade.
// Páginas que usam esse topo (a lista igual está no script do index.html).
export const PREHERO_PATHS = ['/', '/catalogo-digital'];

export function removePrehero(): void {
  const root = document.documentElement;
  if (!root.classList.contains('vt-pre')) return;
  root.classList.remove('vt-pre');
  document.getElementById('vt-prehero')?.remove();
}
