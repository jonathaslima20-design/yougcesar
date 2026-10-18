# Plano de SEO — VitrineTurbo

Auditoria feita em 18/10/2026. Início da execução: 19/10/2026.

## Expectativa realista

O 1º lugar não é garantido. Os termos amplos ("catálogo digital", "catálogo para WhatsApp") são dominados pelo próprio WhatsApp, Loja Integrada, Tecnoblog, Wati, Stone e Loggi.

| Tipo de busca | Meta | Prazo estimado |
|---|---|---|
| Cauda longa / nichos | 1ª página | 2–4 meses |
| Termos médios | Top 3 | 6–9 meses |
| Termos amplos | Disputa pelo topo | 9–12+ meses |

---

## Diagnóstico

### 🔴 Críticos — sabotam a indexação hoje

1. **A canonical aponta para a home em quase todas as páginas.**
   - O `index.html` traz `canonical = https://vitrineturbo.com/`. Só o `src/hooks/usePageSEO.ts` a altera, e apenas para a home.
   - Ficam apontando para a home: páginas pilares, posts do blog, central de ajuda, lojas, produtos e as versões /es e /en.
   - Em produção, `/catalogo-para-whatsapp` entrega `canonical="https://vitrineturbo.com/"`. O Google trata essas páginas como cópias da home.
2. **O Google recebe uma página vazia.**
   - O HTML servido tem cerca de 5,9 KB, com `<div id="root"></div>` e nada mais. Todo o conteúdo depende de JavaScript.
   - O `netlify/edge-functions/meta-handler.ts` gera HTML só para robôs de rede social. Ele exclui o Googlebot de propósito, para evitar cloaking.
3. **O JavaScript principal tem 3,8 MB, sem nenhum `React.lazy`.**
   - As 98 páginas, incluindo dashboard, admin e exceljs, são carregadas para todo visitante da landing.
   - O número foi medido pelo `dist/` local. O PageSpeed Insights estava sem cota no dia.
4. **Páginas inexistentes retornam 200 (soft 404).**
   - Exemplo: `/pagina-que-nao-existe-xyz`. Qualquer slug inválido vira uma "loja" vazia e indexável.

### 🟠 Importantes

5. **Links quebrados no rodapé da landing:** `/cadastro` e `/ajuda` não existem como rotas (`src/pages/LandingPage.tsx`, linhas ~921 e ~928).
6. **A landing não linka as páginas pilares.**
   - `/catalogo-para-whatsapp`, `/loja-virtual-sem-taxa` e `/dominio-proprio` ficam órfãs.
   - A landing tem **7 H1**, porque os mockups usam `<h1>`.
   - Há 39 imagens sem `alt`.
7. **Conteúdo raso.**
   - Blog: 20 posts de 237 a 590 palavras, todos publicados em 18/07/2026, quase sem links internos.
   - Páginas pilares: só 4 cards cada (`src/data/pillarPages.ts`).
   - Referência: quem está no topo tem guias de 1.500 a 3.000 palavras.
8. **Avaliação no JSON-LD sem avaliações reais por trás.**
   - O `aggregateRating` diz 4,8 com 3.000 avaliações, sem avaliações reais na página.
   - Isso viola as diretrizes de dados estruturados e pode gerar ação manual do Google.
9. **Sitemap incompleto** (`netlify/edge-functions/sitemap.ts`).
   - Faltam `/planos`, os artigos de ajuda, as lojas e os produtos.
   - A produção ainda lista `/catalogo-digital-gratis`, uma URL que redireciona. Já corrigido nesta branch.
10. **Idiomas sem hreflang:** /es, /en e /pt não têm hreflang e apontam a canonical para a home em português.
11. **Lojas com domínio próprio duplicadas:** o mesmo conteúdo existe em `vitrineturbo.com/slug` e no domínio da loja, sem canonical cruzada.
12. **Conflito de marca:** `vitrineturbo.com.br` é **outro produto** (criativos de foto com IA), com o mesmo nome e canonical própria. Ele disputa a busca pelo próprio nome "VitrineTurbo".
13. **Lixo no `usePageSEO.ts`:** o `PAGE_SEO` tem `/funcionalidades`, `/integracoes` e `/faq`, que não são rotas.

---

## Ordem de execução

### Passo 1 — Medir o ponto de partida (dia 1, sem código)
- [ ] Confirmar acesso ao Google Search Console de `vitrineturbo.com`. Se não existir, configurar.
- [ ] Registrar o "antes":
  - páginas indexadas;
  - relatório "Página com canonical escolhida pelo Google";
  - consultas com cliques;
  - Core Web Vitals.
- [ ] Rodar o PageSpeed Insights (mobile) na home e numa loja.

### Passo 2 — Canonical + 404 + noindex (1–2 dias)
- [ ] Canonical própria por rota: blog, pilares, ajuda, lojas, produtos, `/planos`.
- [ ] Nas lojas com domínio próprio, apontar a canonical para o domínio da loja.
- [ ] Retornar 404 real (ou `noindex`) para slugs de loja e produto inexistentes. O meta-handler já consulta o banco.
- [ ] Colocar `noindex` em dashboard, `/:slug/conta/*`, pedido, checkout, login e register.
- [ ] Limpar do `usePageSEO.ts` as rotas que não existem.

### Passo 3 — Correções rápidas (mesmo deploy do passo 2)
- [ ] Consertar os links do rodapé (`/cadastro` → `/register`, `/ajuda` → `/help`).
- [ ] Deixar um único H1 na landing (os mockups passam a usar `div`/`p`).
- [ ] Linkar as 3 páginas pilares no menu e no rodapé da landing.
- [ ] Preencher o `alt` das imagens.
- [ ] Remover o `aggregateRating` do `index.html`.
- [ ] Adicionar os schemas `Organization`, `WebSite`, `BreadcrumbList`, `Article` (blog) e `FAQPage` (landing e pilares).
- [ ] Completar o sitemap: `/planos` e os artigos de ajuda.
- [ ] Pedir nova indexação no Search Console.

> Juntar os passos 2 e 3 num push só economiza build no Netlify.

### Passo 4 — Code-splitting (2–3 dias)
- [ ] Carregar com `React.lazy` + `Suspense` o dashboard, admin, partners, afiliado, checkout e exceljs/jszip.
- [ ] Meta: JS inicial da landing abaixo de 300 KB (gzip) e LCP mobile abaixo de 2,5 s.

### Passo 5 — HTML pronto para o Google (1–2 semanas)
- [ ] Pré-renderizar no build: landing, pilares, blog, categorias do blog e central de ajuda.
- [ ] Para lojas e produtos, injetar título, meta, canonical, JSON-LD (`Product`, `Store`) e o conteúdo principal no HTML **para todos os visitantes**, sem tratamento especial para robôs. Isso não é cloaking.
- [ ] Atenção ao custo: o edge function já roda em toda requisição. Preferir HTML estático onde der, por causa do bloqueio por plano que já aconteceu no Netlify.

### Passo 6 — Conteúdo (a partir da semana 3, contínuo)
- [ ] Reescrever as 3 pilares como guias de mais de 2.000 palavras, com FAQ, comparativos e prints.
- [ ] Aprofundar os 20 posts existentes para mais de 1.200 palavras, com links internos para a pilar do cluster. Atualizar o que já está indexado rende mais rápido que publicar novo.
- [ ] Comparativos: VitrineTurbo vs Kyte, StoreZap, Loja Integrada, Nuvemshop e o catálogo do WhatsApp Business.
- [ ] Nichos: ir de 6 para 30 ou mais (moda, cosméticos, autopeças, calçados, atacado, delivery), usando lojas reais como exemplo.
- [ ] Ferramentas gratuitas como iscas de link:
  - gerador de link de WhatsApp;
  - QR code do catálogo;
  - calculadora "quanto custa a taxa por venda";
  - gerador de descrição de produto.
- [ ] Ritmo: 2 a 3 conteúdos profundos por semana.

### Passo 7 — Indexação das lojas e produtos (depois do passo 5)
- [ ] Sitemap das lojas ativas e dos seus produtos (sitemap index, com arquivos separados).
- [ ] Schema `Product` com preço e disponibilidade.
- [ ] Sem diretório de lojas: o VitrineTurbo não se posiciona como marketplace. Cada loja é indexada individualmente.

### Em paralelo, desde já (sem código)
- [ ] Cadastro em Capterra, B2B Stack, Product Hunt e Google Perfil da Empresa.
- [ ] Decidir sobre o link "Feito com VitrineTurbo" nas lojas: âncora de marca, com opção de remover nos planos maiores.
- [ ] Parcerias (Sebrae, influenciadores de empreendedorismo), canal no YouTube com tutoriais e assessoria de imprensa com dados próprios.

### Por último
- [ ] hreflang pt-BR/es/en, ou `noindex` nos idiomas, quando a internacionalização for para a `main`.

---

## Decisões pendentes

- **Branch:** fazer as correções de SEO numa branch própria a partir da `main` (sugestão), já que a `main` e a `feat/i18n-fase-1` andam separadas.
- **Search Console:** já está configurado?
- **`vitrineturbo.com.br`:** é seu? Se não for, o que fazer com o conflito de marca?
- **Cobrança automática:** o artigo de ajuda "Planos" diz que não há cobrança automática, mas os Termos de Uso falam em renovação automática no Semestral e no Anual. Qual está certo?

## Já feito

- 18/10/2026 — Removidas as menções a plano grátis:
  - código: descrição padrão do meta-handler, JSON-LD com preço 0 e texto de reserva dos Termos (commit local `de1aebb`, sem push);
  - banco: Termos de Uso v1.1, artigo de ajuda "Planos" e post `melhores-plataformas-catalogo-digital-gratis-2026`.
