# VitrineTurbo — Design System da Landing Page

Especificação extraída do código em produção (`src/pages/LandingPage.tsx`, `src/index.css`, `tailwind.config.js`, `src/components/landing/HeroPhoneCarousel.tsx`, `src/components/landing/mockups/*`) e da configuração real do hero no banco (`landing_hero_config` / `landing_hero_screens`), lida em 2026-11-21.

Todas as medidas estão em px, salvo indicação. Breakpoints são os do Tailwind: `sm` 640, `md` 768, `lg` 1024, `xl` 1280.

---

## 1. Estilo geral

**Monocromático editorial / "tech minimal"**. Fundo branco, tipografia preta grande e apertada, bordas finas (hairline) cinza-claro, rótulos em fonte mono caixa-alta, cantos bem arredondados, quase nenhuma sombra. A cor aparece só em pontos de status (verde esmeralda = sucesso/ativo, âmbar = alerta) e dentro dos mockups (que mostram lojas reais coloridas). O contraste "página neutra × celulares coloridos" é a essência do hero.

---

## 2. Tokens

### 2.1 Cores

| Token | Hex | Uso |
|---|---|---|
| `white` | `#FFFFFF` | Fundo principal da página e dos cards internos |
| `surface` | `#F8F9FA` | Fundo de cards/seções alternadas (bento, FAQ, Mercado Pago) |
| `hairline` | `#E4E4E7` | TODAS as bordas de 1px |
| `ink-950` | `#050505` | — |
| `ink-900` | `#0A0A0A` | Texto principal, títulos, botão primário, estado selecionado |
| `ink-700` | `#27272A` | Texto de lista, hover do botão primário |
| `ink-500` | `#52525B` | Subtítulos, parágrafos, links do menu |
| `ink-400` | `#71717A` | Texto auxiliar, índices "01", meta-labels |
| `ink-300` | `#A1A1AA` | Bordas de input/radio não selecionado |
| `ink-200` | (padrão Tailwind zinc-200 `#E4E4E7`) | Linha conectora, bordas de ícone redondo |
| `ink-100` | `#F4F4F5` | — |
| `ink-50` | `#FAFAFA` | Fundo de ícone dentro de card |
| `emerald-500` | `#10B981` | Bolinha de status "online" (badge do hero, "Ativo") |
| `emerald-600` | `#059669` | Números positivos (faturamento, -15%), botão "Pagamento aprovado" |
| `emerald-100 / 700` | `#D1FAE5` / `#047857` | Badge "economize X%" |
| `amber-500 / 600` | `#F59E0B` / `#D97706` | Estoque baixo |
| Grid do fundo | `rgba(10,10,10,0.06)` | Linhas do quadriculado do hero |
| Indicador inativo do carrossel | `#D4D4D8` | Pontos do carrossel |

### 2.2 Tipografia

| Família | Papel | Pesos carregados |
|---|---|---|
| **Inter Tight** | Display: títulos, botões, números grandes, preços. Também é a fonte base do `.vt-root` (landing) | 400, 500, 600, 700, 800 |
| **Inter** | Corpo de texto genérico do app | 300–900 |
| **Geist Mono** | Rótulos/kickers/menu (`.font-mono-label`), sempre CAIXA ALTA, `letter-spacing: -0.01em` | 400, 500, 600 |
| Fraunces | Serifada (carregada, uso pontual) | 500, 600, 500 itálico |

Renderização: `-webkit-font-smoothing: antialiased`, `text-rendering: optimizeLegibility`. Todo `h1/h2/h3` global: Inter Tight, `letter-spacing: -0.02em`.

**Escala tipográfica da landing**

| Estilo | Fonte / peso | Mobile → sm → lg | Line-height | Tracking | Cor |
|---|---|---|---|---|---|
| Hero H1 | Inter Tight 600 | 44 → 64 → **84** | 1.02 | -0.035em | ink-900 |
| Final CTA H2 | Inter Tight 600 | 40 → 56 → 80 | 1.04 | -0.035em | ink-900 |
| Section H2 | Inter Tight 600 | 36 → 48 → 64 | 1.05 | -0.035em | ink-900 |
| Card H3 | Inter Tight 600 | 20 → (lg) 22 | normal | -0.02em | ink-900 |
| FAQ pergunta | Inter Tight 500 | 17 → (lg) 19 | normal | -0.01em | ink-900 |
| Preço do plano | Inter Tight 600 | 44 → (lg) 52 | 1 | -0.03em | — |
| Hero subtítulo | Inter Tight 400 | 18 → (lg) 20 | 1.5 | 0 | ink-500 |
| Parágrafo seção | 400 | 16 → 18 | 1.5 | 0 | ink-500 |
| Corpo card | 400 | 14 | 1.5 | 0 | ink-500 |
| Botão grande | Inter Tight 500 | 15 | — | — | — |
| Botão header | Inter Tight 500 | 13 | — | — | — |
| Menu | Geist Mono, CAIXA ALTA | 12 | — | -0.01em | ink-500 → hover ink-900 |
| Kicker / badge | Geist Mono, CAIXA ALTA | 11 | — | -0.01em | ink-500 / ink-700 |
| Micro-label | Geist Mono, CAIXA ALTA | 9–10 | — | -0.01em | ink-400 |

**Kicker de seção**: sempre começa com barra — `/ como funciona`, `/ funcionalidades`, `/ usuários`, `/ planos`, `/ dúvidas`. 16px acima do H2.

### 2.3 Raios

| Token | Valor | Uso |
|---|---|---|
| `full` | 9999 | Botões, badges, pílulas, ícones redondos |
| `2xl` | 16 | Cards grandes (bento, planos, como-funciona) |
| `xl` | 12 (`--radius`) | Linhas/itens dentro de cards |
| `lg` | 10 | Inputs mock, ícones quadrados |
| `md` | 8 | Chips de tamanho |

### 2.4 Espaçamento e layout

- Container: `max-width: 1280px` (7xl), padding lateral **24px** mobile / **40px** ≥1024. Planos/CTA usam `max-width: 1024px` (5xl); FAQ `896px` (4xl).
- Seções: padding vertical **96px** mobile / **128px** ≥1024, separadas por `border-top: 1px solid #E4E4E7`.
- Título de seção → conteúdo: **56px** (`mt-14`).
- Gap do bento grid: 16px. Gap dos planos: 20px.
- Padding de card: 24px / 28px (lg). Card de plano: 28px / 32px.
- Alternância de fundo das seções: Hero branco → Como funciona branco → Funcionalidades branco → Mercado Pago `surface` → Usuários branco → Depoimentos → Planos branco → FAQ `surface` → CTA final branco → Rodapé branco.

### 2.5 Sombras

Praticamente nenhuma nos elementos da página. Somente:
- `card-hover:hover` → `0 30px 60px -30px rgba(10,10,10,0.25)`
- Celulares do hero (ver §4.3)
- Setas do carrossel: `shadow-sm`

### 2.6 Movimento

- Curva padrão da marca: **`cubic-bezier(0.22, 1, 0.36, 1)`** (ease-out-quint).
- **fadeUp** (entrada): `opacity 0→1`, `translateY(20px→0)`, 0.9s. No hero os filhos entram em cascata (`.stagger`): atrasos 0.05 / 0.12 / 0.19 / 0.26 / 0.33s.
- **reveal** (ao rolar): `opacity 0→1`, `translateY(24px→0)`, 0.9s, disparado por IntersectionObserver.
- **card-hover**: `scale(1.02)`, borda vira `#0A0A0A`, sombra acima; 0.4s.
- **btn-primary:hover**: fundo `#27272A`, `translateY(-1px)`, 0.25s.
- **btn-ghost:hover**: borda `#0A0A0A`, fundo `#F8F9FA`.
- FAQ: ícone `+` gira 45° ao abrir (0.3s).

---

## 3. Componentes da página

### 3.1 Botões
- **Primário**: fundo `#0A0A0A`, texto branco, `border-radius: 9999px`, Inter Tight 500. Hero: padding `16px 28px`, 15px, ícone seta → 16px à direita, gap 8px.
- **Ghost**: borda 1px `#E4E4E7`, fundo transparente, texto `#0A0A0A`, mesmo tamanho.
- **Header**: padding `8px 16px`, 13px.
- **Ícone redondo** (Instagram/FAQ): 36×36, borda 1px, ícone 16px.

### 3.2 Header (fixo)
- Altura 64px, `position: fixed`, z-50. Transparente no topo; após 8px de rolagem vira **glass**: `background: rgba(255,255,255,0.72)`, `backdrop-filter: saturate(180%) blur(18px)`, `border-bottom: 1px solid #E4E4E7`, transição 300ms.
- Esquerda: logo preto, altura 56px. Centro (≥1024): menu Geist Mono 12px caixa alta, gap 24/32px — FUNCIONALIDADES · QUEM USA · PLANOS · FAQ · BLOG · PROGRAMA DE PARCEIROS. Direita: botão Instagram redondo, "Entrar" (ghost, ícone LogIn 14px), "Criar Minha Loja" (primário, só ≥768).

### 3.3 Badge / pílula
`inline-flex`, gap 8, borda hairline, fundo branco, radius full, padding `6px 12px`. Ponto 6×6 `emerald-500` + texto Geist Mono 11px caixa alta `ink-700`.

### 3.4 Card bento
Radius 16, borda hairline, fundo `surface`, padding 24/28. Topo: ícone em quadrado 36×36 (radius 10, borda hairline, fundo branco, ícone 18px stroke 2) à esquerda; à direita índice "01" Geist Mono 10px `ink-400` (e badge opcional preto 9px). H3 24px abaixo; descrição 14px; mini-UI 20px abaixo, construída com "linhas" brancas radius 12 + borda hairline.

### 3.5 Card de plano
Normal: fundo `surface`. Destacado: fundo `#0A0A0A`, texto branco, tag com borda `white/30`, CTA branco. Lista de benefícios com check em círculo 20×20.

### 3.6 Sticky CTA mobile
Abaixo de 768px, após 600px de rolagem sobe uma barra glass no rodapé com botão primário 100% largura.

---

## 4. HERO — especificação minuciosa

### 4.1 Estrutura da seção

```
section#top  (fundo branco, overflow hidden, position relative)
 ├─ .grid-bg  (quadriculado absoluto)
 └─ container 1280 / padding 24|40
     ├─ bloco texto (max-width 896px, alinhado à ESQUERDA, cascata fadeUp)
     │   ├─ badge  "● +3.000 LOJAS CRIADAS NO BRASIL"
     │   ├─ H1     "Sua loja online, pronta em minutos."      (mt 24)
     │   ├─ p      subtítulo (max-width 672)                   (mt 24)
     │   ├─ botões [Começar Agora →] [Ver Planos →]  gap 12  (mt 32)
     │   └─ nota   "CONFIGURE SUA VITRINE EM MINUTOS" mono 11px ink-400 (mt 16)
     └─ carrossel de celulares (reveal)                      (mt 32 | 40 lg)
```

- Padding da seção: topo **144px** / base **96px** (mobile); topo **176px** / base **128px** (≥1024).
- **Grid de fundo**: linhas de 1px `rgba(10,10,10,0.06)` a cada **64×64px**, com máscara `radial-gradient(ellipse at center, black 35%, transparent 80%)` — o quadriculado some suavemente nas bordas.
- Copy completa do subtítulo: "Catálogo profissional, estoque, pedidos e domínio próprio. Venda pelo WhatsApp ou receba pagamento online via Pix e cartão, você escolhe."

### 4.2 Carrossel (coverflow de 3 celulares)

Configuração real em produção:

| Parâmetro | Valor |
|---|---|
| `mockup_scale` | **1.25** |
| `mockup_shadow` | **sm** |
| `slide_interval_ms` | **2000** (troca a cada 2s) |
| `autoplay` | sim |
| `pause_on_hover` | não |
| Telas ativas | 8 (ver §4.6) |

Altura da área do carrossel: `clamp(540·s, 104vw·s, 620·s)` → com s=1.25: **`clamp(675px, 130vw, 775px)`**. Largura 100% do container, `overflow: hidden`.

Cada celular é posicionado absoluto no centro (`top:50%; left:50%; translate(-50%,-50%)`) e depois deslocado:

| Posição | translateX (desktop / mobile) | scale (desktop / mobile) | opacity | z-index |
|---|---|---|---|---|
| Central (ativo) | 0 | **1.25** / 1.25 | 1 | 10 |
| Vizinho ±1 | **±60%** / ±52% da largura do celular | **1.00** (0.80×1.25) / **0.85** (0.68×1.25) | **0.52** | 9 |
| ±2 ou mais | — | — | 0 (invisível) | ≤8 |

- Ordem do transform: `translate(-50%,-50%) translateX(N%) scale(S)` (o deslocamento é calculado sobre a largura NÃO escalada).
- Transição: `transform 500ms cubic-bezier(0.22,1,0.36,1), opacity 500ms ease`.
- O carrossel é circular (o último vizinho do primeiro é o último slide).
- Celulares laterais não recebem clique.
- **Setas** (só ≥768): botões redondos 44×44 nas bordas esquerda/direita, centralizados na vertical, fundo `white/90`, borda 1px, `shadow-sm`, chevron 20px.
- **Indicadores** (32px abaixo): pílulas de 6px de altura, gap 8; ativa = 28px de largura `#0A0A0A`; inativas = 8px `#D4D4D8`; transição 300ms.
- Swipe no touch: arrasto >40px troca de slide.

### 4.3 Moldura do celular (iPhone 16 Pro Max estilizado)

Base: largura `clamp(170px, 46vw, 270px)` (antes do scale), proporção **393 : 852**.
No desktop o central fica com 270 × 585 px × 1.25 = **≈ 338 × 732 px** visíveis.

| Camada | Especificação |
|---|---|
| Corpo (bezel) | fundo **`#1A1A1A`**, `border-radius: 14% / 6.4%` (elíptico — % da largura / % da altura), `padding: 3.2%` (≈ 8.6px a 270) |
| Brilho interno do corpo | `inset 0 0 0 1px rgba(255,255,255,0.04), inset 0 2px 4px rgba(255,255,255,0.06)` |
| Sombra externa (**sm**, em uso) | `0 20px 30px rgba(0,0,0,0.12), 0 8px 14px rgba(0,0,0,0.08)` |
| Tela | `border-radius: 9.5% / 4.4%`, `overflow: hidden` |
| Dynamic Island (da moldura) | centralizada, `top: 1.6%`, largura 32%, altura 4%, preta, radius 50px, z-30; dentro, lente da câmera alinhada à direita (`padding-right: 10%`): círculo 18% × 52%, `radial-gradient(circle at 38% 38%, #243040 0%, #08121c 55%, #000 100%)` |
| Botões laterais | cor `#0F0F0F`, largura 2.5px, saindo 2px para fora. Esquerda: Action em top 14% (altura 3.5%), Volume+ top 21% (7%), Volume− top 30% (7%), radius `2px 0 0 2px`. Direita: Power top 24% (11%), radius `0 2px 2px 0` |

Sombras alternativas disponíveis no admin (para variações):
- md: `0 35px 50px rgba(0,0,0,.18), 0 12px 20px rgba(0,0,0,.10)`
- lg (padrão do código): `0 50px 70px rgba(0,0,0,.25), 0 16px 28px rgba(0,0,0,.15), 0 4px 10px rgba(0,0,0,.10)`
- xl: `0 60px 90px rgba(0,0,0,.30), 0 20px 35px rgba(0,0,0,.18), 0 6px 14px rgba(0,0,0,.12)`

### 4.4 Conteúdo da tela — canvas fixo 393 × 852

O conteúdo é desenhado em um canvas de **393 × 852 px** (tamanho real do iPhone) e escalado com `transform: scale(larguraDaTela / 393)`, `transform-origin: top left`. Projete tudo nesse canvas.

```
0   ┌───────────────────────────────┐
    │ STATUS BAR  (54px, #111)      │
54  ├───────────────────────────────┤
    │ BROWSER BAR (52px, #111)      │  ← Safari escuro
106 ├───────────────────────────────┤
    │ CONTEÚDO (746px)              │  ← rolável (scroll_y)
    │                               │
852 └───────────────────────────────┘
```

**Status bar (54px, fundo `#111111`)**
- Segunda Dynamic Island desenhada no canvas: 120 × 34, preta, radius full, top 12, centralizada.
- Hora à esquerda: left 28, bottom 10, 15px semibold, branca, tracking-tight (ex.: "11:33", "16:11", "9:47").
- Direita (right 28, bottom 10, gap 6): sinal (4 barras 3px, alturas 4.5/7/9.5/12, raio 0.8, branco) · Wi-Fi (3 arcos stroke 1.5 + ponto) 16×12 · bateria 28×13 (contorno 50% opaco, raio 3.5, preenchimento branco 19×9 raio 2, pino lateral 50%).

**Browser bar (52px, fundo `#111111`, borda inferior `rgba(255,255,255,0.10)`)**
- Linha flex, padding horizontal 16, gap 8, centralizada.
- Voltar `‹` (11×18, stroke 2.2, branco) em área 32×32 · Avançar `›` com opacidade 30%.
- **Pílula de endereço**: flex-1, altura 36, radius 10, fundo `rgba(255,255,255,0.12)`, padding 0 12, gap 6. Cadeado 11×13 stroke `rgba(255,255,255,0.6)` + URL 12.5px `rgba(255,255,255,0.85)`, truncada. Ex.: `https://kingstore.com.br`.
- Compartilhar (16×18, stroke 1.9) · Abas (dois quadrados sobrepostos 12.5×12.5 raio 3 com "2" 7px semibold).

**Área de conteúdo**: `translateY(-scroll_y)` (transição 150ms) para mostrar a tela "rolada". Barra de rolagem fina à direita: trilho a 3px da borda, largura 4, top 8, cor do polegar `rgba(156,163,175,0.4)`, polegar mínimo 30px.

### 4.5 Telas (tipos de mockup)

#### A) `storefront` — Vitrine da loja (canvas 393 de largura)
Padding lateral 16.
1. **Capa**: top 16, largura 361, proporção **960:860**, `border-radius: 52px`, imagem `cover` (fallback gradiente slate-300→slate-400).
2. **Avatar**: círculo **192×192**, sobe 80px sobre a capa (`margin-top: -80px`), borda 4px na `border_color`, `shadow-lg`, imagem cover. Centralizado.
3. **Nome da loja**: 16px abaixo, bold, `24px × fontScale`, `heading_font_family`, cor `text_color`, centralizado.
4. **Bio**: 16px abaixo, `14px × fontScale`, opacidade 60%, max-width 320, centralizada.
5. **Botões sociais**: 24px abaixo, círculos **56×56**, gap 16, borda 1px `border_color`, fundo transparente, ícone 24px na `icon_color`. Ordem: carrinho · WhatsApp · Instagram · localização (opcional telefone).
6. **Banner promocional** (opcional): 16px laterais, radius 12, altura automática.
7. **Título da categoria**: semibold `18px × fontScale`, 12px de margem abaixo.
8. **Grade de produtos**: 2 colunas, gap 12, até 4 itens, padding inferior 40.
   - **Card**: radius 12, borda 1px `border_color`, `shadow` leve, fundo `bg_color`.
   - Imagem quadrada com padding 8; dentro, imagem com radius 8, borda + `shadow-sm`.
   - Badge de desconto no canto superior direito (top/right 12): `-23%`, fundo `#16A34A`, branco 10px, radius 6, padding 2×6.
   - Corpo padding 8: título semibold `12px × fontScale`, 2 linhas (min 32px); preço antigo 10px riscado `#9CA3AF`; preço bold `14px × fontScale` na `accent_color` ("R$ 229,00").
   - Botão "Adicionar": separado por borda superior (pt 6, mt 8), altura 28, radius 6, `button_bg_color`/`button_text_color`, 10px medium, ícone carrinho 12px.
- `fontScale`: sm 0.875 · md 1 · **lg 1.125**.

#### B) `product_detail` — Página do produto (fundo branco)
Padding 16.
- "← Voltar para vitrine" 14px `#4B5563`, ícone 16px.
- Badges: "Categoria" (pílula cinza-100, borda gray-200, 12px) + desconto (`#16A34A`, branco, ex. "-33%").
- Título 24px bold `#111827`.
- Preço (24px de margem acima, 32 abaixo): antigo 18px riscado gray-400; atual **30px bold** gray-900.
- Galeria: imagem quadrada radius 8, badge de desconto top-left (12px bold, radius 6). Abaixo, 4 miniaturas 4:3 (gap 16, radius 8); selecionada com borda 2px `#111827` + `shadow-md`.
- "Cores Disponíveis" (18px semibold): chips com bolinha 16px + nome, padding 8×12, radius 8, borda gray-200.
- "Tamanhos Disponíveis": círculos **48×48**, borda 2px, primeiro selecionado com borda gray-900, texto 14px semibold.
- CTA: altura 44, radius 6, `button_color` (`#0F172A`), branco 14px, ícone carrinho 20px — "Adicionar ao Carrinho".
- "Descrição" 18px semibold + texto 14px gray-600 leading-relaxed.
- Vendedor: avatar 40px + nome 14px + "Vendedor" 12px, borda superior gray-100.

#### C) `my_products` — Painel "Meus Produtos" (fundo `#F9FAFB`)
Padding 16×24, gap 16.
- Título "Meus Produtos" 24px bold + "48 produto(s) cadastrado(s)" 14px gray-500. À direita botão preto "+ Novo Produto" (altura 32, radius 6, 12px).
- Toolbar: alternador grade/lista (fundo gray-100, radius 8, p 2; ativo branco com sombra) + botão "Reordenar" contornado.
- Busca: altura 36, radius 6, ícone lupa, placeholder "Buscar por nome, categoria ou marca...".
- Filtros em pílula 12px: **Todos** (preto) · Visíveis · Ocultos (cinza-100).
- Grade 2 colunas gap 12, até 6 cards: radius 8, borda gray-200, `shadow-sm`; imagem quadrada com checkbox 16px no topo-esquerdo; corpo p 10: título 11px semibold 2 linhas, preço 12px bold `#0F172A`, linha de métricas 10px gray-400 (olho + visualizações, balão + número); rodapé com badge "✓ Visível" (emerald-50/700, 9px) e **switch** 28×16 verde `#10B981` com bolinha branca 12px.

#### D) `dashboard` — Painel (fundo `#F9FAFB`)
- "Dashboard" 24px bold + botão preto "Ver Minha Vitrine" (ícone external-link). "Bem-vindo de volta, João!" 14px gray-500.
- Seletor "Últimos 30 dias ⌄" (altura 36, borda, radius 6).
- 4 cards de estatística 2×2 gap 16: radius 8, borda, `shadow-sm`, padding 24; rótulo 14px medium gray-500 + ícone 16px gray-400; valor **24px bold**; "total" 12px. Valores reais: Produtos **348** · Visualizações **4.2k** · Visitantes **1847** · Leads **689**.
- Card de gráfico "Visualizações e Leads / Últimos 30 dias": SVG 340×140, 4 linhas de grade `#F1F5F9`, linha de visualizações `#0F172A` e de leads `#16A34A` (stroke 2, com 3 pontos r=3 cada), eixo X 01/05/10/15/20/25 9px `#94A3B8`, legenda centralizada.

### 4.6 Sequência real das 8 telas em produção

| # | Rótulo | Tipo | scroll_y | Hora | URL |
|---|---|---|---|---|---|
| 1 | KingStore – Página principal | storefront | 52 | 11:33 | https://kingstore.com.br |
| 2 | Villa Mare – Página principal | storefront | 10 | 16:11 | https://villamare.com.br |
| 3 | KingStore – Produtos | storefront | 663 | 11:35 | https://kingstore.com.br |
| 4 | Villa Mare – Produtos | storefront | 626 | 16:15 | https://villamare.com.br |
| 5 | KingStore – Detalhe do produto | product_detail | 39 | — | https://kingstore.com.br |
| 6 | Villa Mare – Detalhe do produto | product_detail | 41 | — | https://villamare.com.br/biquini-verde-esmeralda-cortininha |
| 7 | Meus Produtos | my_products | 0 | 9:47 | https://tpmotors.com.br |
| 8 | Dashboard | dashboard | 0 | 12:55 | https://vitrineturbo.com |

**Tema "King Store" (escuro, streetwear)**
- `bg_color #100F0F`, `text_color #FFFFFF`, `accent_color #FFFFFF` (preços brancos)
- `button_bg_color #A6FF00` (verde-limão neon), `button_text_color #000000`, `icon_color #A6FF00`
- borda padrão `#E4E4E7`, fontes padrão (Inter / Inter Tight), tamanho md
- Bio: "Os melhores produtos com os melhores precos" · Categoria: "Ofertas" · com banner promocional
- Produtos (preço → promo): Camiseta Frase Oversized Malcom X 289→229 · Camiseta Oversized Treino Preta Mith Obsessão Vence Talento 189→149 · Camiseta Oversized Dragon Ball Z Vegeta 199→167 · Camiseta Frase Oversized Tupac 229→219
- Detalhe: "Tênis Nike Dunk Low Travis Cactus", R$ 299,90 → R$ 199,90, badge "-33%", tamanhos 38–42, cores preto/branco/azul/vermelho, vendedor "Loja Premium".

**Tema "Villa Mare Beachwear" (claro, moda praia)**
- `bg_color #FCF7ED` (creme areia), `text_color #163833` e `icon_color #163833` (verde-petróleo escuro)
- `button_bg_color #163833`, `button_text_color #F8FAFC`, `accent_color #0F172A`, `border_color #E4E4E7`
- Fonte Inter / títulos Inter Tight, **tamanho lg (×1.125)**
- Bio: "Moda praia elegante para mulheres solares. ☀️ Vista-se de mar." · Categoria: "Destaques" · sem banner
- Produtos: Biquíni Meia Taça Texturizado Laranja 189→139 · Biquíni Bordô com Bojo e Alças de Esferas 199→149 · Biquíni Esmeralda Cortininha com Calcinha Asa Delta 239→219 · Biquíni Branco com Top Faixa e Recorte Central 229→199
- Detalhe: Biquíni Esmeralda, R$ 239,00 → R$ 219,00, tamanhos P/M/G, cores preto/branco.

**Meus Produtos (loja de capacetes)**: Capacete Norisk Route FF345 R$ 849 (142 vis.) · Race Tech Signal Gear R$ 522 (98) · LS2 Vector 2 Carbon R$ 1.299 (67) · Norisk Darth 2 R$ 565 (203) · Boné Streetwear R$ 69,90 · Jaqueta Corta-Vento R$ 349,90. Todos visíveis, modo grade.

> As imagens (capas, avatares, produtos) estão no Storage público em `.../storage/v1/object/public/public/landing-hero/...`. Para o design system, use fotos equivalentes ou essas mesmas.

**Por que funciona visualmente**: a alternância escuro (King) / claro (Villa Mare) entre o celular central e os laterais cria contraste no coverflow; a moldura e as barras de status/navegador escuras (`#111`) unificam todos os celulares independente do tema da loja.

---

## 5. Esqueleto HTML/CSS de referência do celular

```html
<div class="phone">               <!-- largura 270, aspect 393/852 -->
  <div class="phone-body">
    <div class="phone-screen">
      <div class="canvas">          <!-- 393×852, scale(largura/393) -->
        <div class="status-bar">…</div>
        <div class="browser-bar">…</div>
        <div class="content">…</div>
      </div>
      <div class="island"><span class="lens"></span></div>
    </div>
  </div>
  <span class="btn l1"></span><span class="btn l2"></span><span class="btn l3"></span><span class="btn r1"></span>
</div>
```

```css
.phone{position:relative;width:270px;aspect-ratio:393/852}
.phone-body{position:absolute;inset:0;overflow:hidden;border-radius:14%/6.4%;background:#1a1a1a;padding:3.2%;
  box-shadow:0 20px 30px rgba(0,0,0,.12),0 8px 14px rgba(0,0,0,.08),
             inset 0 0 0 1px rgba(255,255,255,.04),inset 0 2px 4px rgba(255,255,255,.06)}
.phone-screen{position:relative;width:100%;height:100%;overflow:hidden;border-radius:9.5%/4.4%}
.canvas{position:absolute;top:0;left:0;width:393px;height:852px;transform-origin:top left}
.status-bar{position:absolute;top:0;left:0;right:0;height:54px;background:#111}
.browser-bar{position:absolute;top:54px;left:0;right:0;height:52px;background:#111;border-bottom:1px solid rgba(255,255,255,.1)}
.content{position:absolute;top:106px;left:0;right:0;bottom:0;overflow:hidden}
.island{position:absolute;left:50%;transform:translateX(-50%);top:1.6%;width:32%;height:4%;border-radius:50px;background:#000;
  display:flex;align-items:center;justify-content:flex-end;padding-right:10%;z-index:30}
.lens{width:18%;height:52%;border-radius:50%;background:radial-gradient(circle at 38% 38%,#243040 0%,#08121c 55%,#000 100%)}
.btn{position:absolute;width:2.5px;background:#0f0f0f}
.l1{left:-2px;top:14%;height:3.5%;border-radius:2px 0 0 2px}
.l2{left:-2px;top:21%;height:7%;border-radius:2px 0 0 2px}
.l3{left:-2px;top:30%;height:7%;border-radius:2px 0 0 2px}
.r1{right:-2px;top:24%;height:11%;border-radius:0 2px 2px 0}
/* coverflow */
.slide{position:absolute;top:50%;left:50%;transition:transform .5s cubic-bezier(.22,1,.36,1),opacity .5s ease}
.slide.center{transform:translate(-50%,-50%) scale(1.25);opacity:1;z-index:10}
.slide.left  {transform:translate(-50%,-50%) translateX(-60%) scale(1);opacity:.52;z-index:9}
.slide.right {transform:translate(-50%,-50%) translateX(60%)  scale(1);opacity:.52;z-index:9}
```

---

## 6. Checklist para reproduzir o hero

1. Fundo branco + quadriculado 64px com máscara radial.
2. Bloco de texto alinhado à esquerda (não centralizado), H1 84px Inter Tight 600, tracking -3.5%.
3. Badge mono com ponto verde; dois botões pílula (preto + contorno), ambos com seta.
4. Nota mono 11px cinza abaixo dos botões.
5. Carrossel coverflow de 3 celulares visíveis: central 1.25×, laterais 1.0× a 52% de opacidade, deslocados 60%.
6. Moldura `#1A1A1A` com raio elíptico 14%/6.4%, Dynamic Island + botões laterais, sombra suave.
7. Topo de cada tela: status bar + Safari escuro `#111` com URL real da loja.
8. Telas alternando loja escura (King Store, neon `#A6FF00`) e clara (Villa Mare, `#FCF7ED`/`#163833`), mais painel admin.
9. Indicadores em pílula (ativo 28px preto) e troca automática a cada 2s com easing `cubic-bezier(.22,1,.36,1)`.
