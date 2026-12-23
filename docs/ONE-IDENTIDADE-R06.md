# Identidade visual ONE R06 (Signature Edition) — DFL Finance

Determinação do proprietário (23/12/2026). Os masters são autoridade visual obrigatória: não redesenhar nem reinterpretar. Manual e mandato em `brand/r06/`.

- Assinatura do Finance: `#20C77A`. Marfim `#F5F3ED`, grafite `#12151A`, raio 27/120. Sem moldura branca.
- Maskable, adaptativo Android e Apple touch: marfim integral com a arte na área segura. Notificação e ícone monocromático: silhueta branca "DFL". Favicon: "DFL" + barra verde.
- Masters em `brand/r06/finance/`; variantes: `node scripts/generate-brand-r06.cjs` (saídas versionadas); Android: `scripts/apply-android-brand-r06.cjs`; proteção: `scripts/test-brand-r06.cjs`.

## Substituído

`assets/branding/`, `public/icon.svg`, `generate-app-icons.py`, `generate-launcher-identity.py`, a geração por `@capacitor/assets` no APK e o ícone de notificação. Cor de notificação `#0f766e` → `#20C77A`. Endereços de ícone com `?v=r06`.

## Preservado

`appId`, assinatura, sessão, dados, banco e bot financeiro. Nenhuma publicação.

## Pendente

APK não compilado; launcher, notificação real, splash do Android 12, PWA instalada e atualização in-place exigem homologação física. Publicação exige os gates e a confirmação do proprietário.

## Abertura animada

`BrandOpening` usa a geometria do master: entrada curta e, enquanto o app carrega de verdade, a barra da assinatura indica o carregamento. Sem espera artificial; respeita movimento reduzido. Usada na abertura, no carregamento e no login onde houver.
