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

## Continuidade (23/12/2026)

- Splash Android segue o tema do sistema (claro `#F8F9FA`, escuro `#0F172A`) e a WebView fica transparente até a primeira pintura; abertura e carregamento no mesmo tamanho.
- Testado: tipos, lint, jest financeiro 14/14, `test-brand-r06`; build móvel aberto em navegador local com credenciais fictícias, claro e escuro.
- `scripts/check-v41-1-stable-release.mjs` já falhava antes ("fatura sem destino contextual").
- Comparação de todos os `scripts/test-*`/`check-*` com `main`: 51 falhas antes e as mesmas 51 depois (preexistentes); nenhuma nova.
- **Pendente:** APK e S24 Ultra não executados.
- **Integração:** branch parte de `main` (7254405); o dono da engenharia do Finance absorve estes commits sem reconstruir; sem PR, merge ou deploy.
