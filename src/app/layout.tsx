// src/app/layout.tsx
import type { Metadata, Viewport } from 'next'
import { Poppins } from 'next/font/google'
import './globals.css'
import { ToastProvider } from '@/contexts/ToastContext'
import { ThemeProvider } from '@/contexts/ThemeContext'
import { BottomNavOverlayProvider } from '@/contexts/BottomNavOverlayContext'
import CapacitorStatusBar from '@/components/CapacitorStatusBar'
import { NativeAuthProvider } from '@/contexts/NativeAuthContext'

const poppins = Poppins({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-poppins',
  display: 'swap',
})

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL ||
      (process.env.NEXT_PUBLIC_APP_ENV === 'hml'
        ? 'https://dfl-finance-hml.vercel.app'
        : 'http://localhost:3000')
  ),
  title: 'DFL Finance',
  applicationName: 'DFL Finance',
  description: 'Controle financeiro pessoal e empresarial',
  manifest: '/manifest.json?v=r06',
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
  icons: {
    icon: [
      {
        url: '/favicon.ico?v=r06',
      },
      {
        url: '/favicon-16x16.png?v=r06',
        sizes: '16x16',
        type: 'image/png',
      },
      {
        url: '/favicon-32x32.png?v=r06',
        sizes: '32x32',
        type: 'image/png',
      },
      {
        url: '/icon-192x192.png?v=r06',
        sizes: '192x192',
        type: 'image/png',
      },
      {
        url: '/icon-512x512.png?v=r06',
        sizes: '512x512',
        type: 'image/png',
      },
    ],
    shortcut: '/favicon.ico?v=r06',
    apple: [
      {
        url: '/apple-touch-icon.png?v=r06',
        sizes: '180x180',
        type: 'image/png',
      },
    ],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'DFL Finance',
  },
  openGraph: {
    type: 'website',
    locale: 'pt_BR',
    title: 'DFL Finance',
    description: 'Controle financeiro pessoal e empresarial com inteligência Certim.',
    images: [{ url: '/icon-512x512.png', width: 512, height: 512, alt: 'DFL Finance' }],
  },
  twitter: {
    card: 'summary',
    title: 'DFL Finance',
    description: 'Controle financeiro pessoal e empresarial com inteligência Certim.',
    images: ['/icon-512x512.png'],
  },
  formatDetection: {
    telephone: false,
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  maximumScale: 1,
  userScalable: false,
  themeColor: '#0E151B',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html
      lang="pt-BR"
      className={`${poppins.variable} font-sans antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                var storedTheme = localStorage.getItem('theme');
                var isDark = storedTheme === 'dark' ||
                  (!storedTheme && window.matchMedia('(prefers-color-scheme: dark)').matches);
                var root = document.documentElement;
                var themeColor = isDark ? '#0e151b' : '#f7f6f2';

                root.classList.toggle('dark', isDark);
                root.style.colorScheme = isDark ? 'dark' : 'light';
                root.style.backgroundColor = themeColor;

                var meta = document.querySelector('meta[name="theme-color"]');
                if (!meta) {
                  meta = document.createElement('meta');
                  meta.setAttribute('name', 'theme-color');
                  document.head.appendChild(meta);
                }
                meta.setAttribute('content', themeColor);
              } catch (_) {}
            `,
          }}
        />
      </head>
      <body className="min-h-[100dvh] bg-[#F7F6F2] text-gray-900 selection:bg-teal-500/30 transition-colors duration-300 dark:bg-[#0E151B] dark:text-gray-100">
        <NativeAuthProvider>
          <ThemeProvider>
            <CapacitorStatusBar />
            <ToastProvider>
              <BottomNavOverlayProvider>
                {children}
              </BottomNavOverlayProvider>
            </ToastProvider>
          </ThemeProvider>
        </NativeAuthProvider>
      </body>
    </html>
  )
}
