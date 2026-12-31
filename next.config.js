// next.config.js

const withPWA = require('next-pwa')({
  dest: 'public',

  disable:
    process.env.NODE_ENV === 'development',

  register: true,
  // Next App Router emits this build-only manifest, but Next start/Vercel do
  // not serve /_next/app-build-manifest.json. Workbox rejects the whole
  // precache installation on that 404. Keep only browser-fetchable assets.
  buildExcludes: [/^app-build-manifest\.json$/],
  skipWaiting: true,

  /*
   * O DFL Finance é local-first.
   *
   * Ao navegar via App Router, o navegador pode trocar de
   * rota sem fazer uma navegação HTML tradicional. Sem esta
   * opção, a rota visitada pode nunca entrar no cache do SW
   * e falhar quando a PWA for reaberta offline.
   */
  cacheOnFrontEndNav: true,

  /*
   * O syncEngine já reage ao evento "online" e processa a
   * fila local. Não queremos um reload forçado competindo
   * com mutações pendentes quando a rede reaparecer.
   */
  reloadOnOnline: false,

  cacheStartUrl: true,
  dynamicStartUrl: true,

  /*
   * Se uma rota ainda não tiver sido visitada/cacheada,
   * mostramos um fallback controlado pelo próprio app em
   * vez da tela genérica "Você está offline" do navegador.
   */
  fallbacks: {
    document: '/offline',
  },

  // Extensão de push/notificationclick.
  // O fetch/cache continua sob responsabilidade do Workbox.
  customWorkerDir: 'worker',

  /*
   * IMPORTANTE:
   * Ao informar runtimeCaching manualmente, deixamos de
   * depender implicitamente do conjunto padrão do next-pwa.
   * Por isso o shell local do app é declarado aqui.
   *
   * Regras mais específicas vêm antes das mais amplas.
   */
  runtimeCaching: [
    {
      urlPattern:
        /^https:\/\/fonts\.googleapis\.com\/.*/i,
      handler: 'CacheFirst',
      options: {
        cacheName:
          'google-fonts-cache',
        expiration: {
          maxEntries: 10,
          maxAgeSeconds:
            60 * 60 * 24 * 365,
        },
      },
    },

    {
      urlPattern:
        /^https:\/\/bwggczkzsqcdeayyysmx\.supabase\.co\/storage\/v1\/object\/public\/.*/i,
      handler: 'CacheFirst',
      options: {
        cacheName:
          'supabase-storage-cache',
        expiration: {
          maxEntries: 50,
          maxAgeSeconds:
            60 * 60 * 24 * 30,
        },
      },
    },

    /*
     * Chunks imutáveis gerados pelo Next.
     */
    {
      urlPattern:
        /\/_next\/static\/.*$/i,
      handler: 'CacheFirst',
      options: {
        cacheName:
          'next-static-assets',
        expiration: {
          maxEntries: 160,
          maxAgeSeconds:
            60 * 60 * 24 * 30,
        },
      },
    },

    /*
     * JS/CSS e fontes locais do app.
     */
    {
      urlPattern:
        /\.(?:js|css|woff|woff2|ttf|otf)$/i,
      handler:
        'StaleWhileRevalidate',
      options: {
        cacheName:
          'app-static-resources',
        expiration: {
          maxEntries: 160,
          maxAgeSeconds:
            60 * 60 * 24 * 30,
        },
      },
    },

    /*
     * Imagens e logos locais.
     */
    {
      urlPattern:
        /\.(?:png|jpg|jpeg|gif|webp|svg|ico)$/i,
      handler:
        'StaleWhileRevalidate',
      options: {
        cacheName:
          'app-image-resources',
        expiration: {
          maxEntries: 160,
          maxAgeSeconds:
            60 * 60 * 24 * 30,
        },
      },
    },

    // Navigation HTML shares the cache populated by cacheOnFrontEndNav.
    // RSC, APIs, OAuth and cross-origin data must never receive cached HTML.
    {
      urlPattern: ({ url, request }) => {
        if (url.origin !== self.location.origin) return false
        if (url.pathname.startsWith('/api/') || url.pathname === '/api' ||
            url.pathname.startsWith('/auth/') || url.pathname.startsWith('/_next/')) return false
        if (request.headers.get('RSC') === '1' || url.searchParams.has('_rsc')) return false
        return request.mode === 'navigate' || request.destination === 'document'
      },
      handler: 'NetworkFirst',
      options: {
        cacheName: 'others',
        networkTimeoutSeconds: 3,
        cacheableResponse: { statuses: [200] },
        expiration: { maxEntries: 48, maxAgeSeconds: 60 * 60 * 24 * 30 },
      },
    },
  ],
})

/** @type {import('next').NextConfig} */
const isMobileBuild =
  process.env.DFL_BUILD_TARGET === 'mobile'

const nextConfig = {
  reactStrictMode: true,
  // A preview trusts precisely its own Vercel-generated URL, only for the
  // isolated HML backend. No wildcard hosts or custom aliases.
  env: {
    NEXT_PUBLIC_DFL_HML_PREVIEW_ORIGIN:
      process.env.VERCEL_ENV === 'preview' &&
      process.env.NEXT_PUBLIC_SUPABASE_URL === 'https://lsjlbssmasghzrbfnlkl.supabase.co' &&
      /^[a-z0-9-]+\.vercel\.app$/.test(process.env.VERCEL_URL || '')
        ? `https://${process.env.VERCEL_URL}` : '',
    // OAuth is opt-in only for the temporary R19 custom environment, never
    // a generic preview. The unique generated URL must also be allowed in HML Auth.
    NEXT_PUBLIC_DFL_HML_CERT_ORIGIN:
      process.env.VERCEL_ENV === 'preview' &&
      process.env.VERCEL_TARGET_ENV === 'certificacao-r19' &&
      process.env.NEXT_PUBLIC_SUPABASE_URL === 'https://lsjlbssmasghzrbfnlkl.supabase.co' &&
      /^[a-z0-9-]+\.vercel\.app$/.test(process.env.VERCEL_URL || '')
        ? `https://${process.env.VERCEL_URL}` : '',
  },
  ...(isMobileBuild ? {} : {
    async headers() {
      return [{
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=(), payment=()' },
        ],
      }]
    },
  }),

  /*
   * Dois targets, um único produto:
   *
   * - web: runtime Next normal na Vercel;
   * - mobile: export estático para o WebView Capacitor.
   *
   * As APIs NÃO fazem parte do runtime mobile.
   * Elas continuam hospedadas na Vercel e são acessadas
   * pela fronteira criada em src/lib/runtime/apiUrl.ts.
   */
  ...(isMobileBuild
    ? {
        output: 'export',
        trailingSlash: true,
      }
    : {}),

  /*
   * O build web/Vercel usa o runtime normal do Next.
   * O build Capacitor permanece separado.
   */

  eslint: {
    ignoreDuringBuilds: false,
  },

  env: {
    NEXT_PUBLIC_COMMIT_SHA:
      process.env.NEXT_PUBLIC_COMMIT_SHA ||
      process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA ||
      process.env.VERCEL_GIT_COMMIT_SHA ||
      '',
  },

  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname:
          'bwggczkzsqcdeayyysmx.supabase.co',
        pathname:
          '/storage/v1/object/public/**',
      },
    ],
    unoptimized: true,
  },

  webpack: (
    config,
    {
      isServer,
    }
  ) => {
    if (!isServer) {
      // next-pwa 5 injects its register.js into entries['main.js'] only.
      // Next 15 App Router loads main-app, so the actual Web shell otherwise
      // generates sw.js but never registers it. Reuse the plugin's own runtime,
      // including its navigation cache policy, rather than creating another SW.
      // The Capacitor binary keeps its existing native/offline lifecycle.
      if (process.env.NODE_ENV !== 'development' && !isMobileBuild) {
        const originalEntry = config.entry
        const registerJs = require.resolve('next-pwa/register.js')
        config.entry = async () => {
          const entries = await originalEntry()
          const main = entries['main-app']
          if (Array.isArray(main) && !main.includes(registerJs)) main.unshift(registerJs)
          return entries
        }
      }
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
      }
    }

    return config
  },
}

module.exports =
  withPWA(nextConfig)
