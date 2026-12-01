import './globals.css'
import 'highlight.js/styles/github-dark.css'
import GlobalSettingsProvider from '@/contexts/GlobalSettingsContext'
import { I18nProvider } from '@/contexts/I18nContext'
import { AuthProvider } from '@/contexts/AuthContext'
import Header from '@/components/layout/Header'
import type { Metadata, Viewport } from 'next'
import { Newsreader } from 'next/font/google'

export const metadata: Metadata = {
  title: {
    default: 'EXELYN AI — Build, preview, and ship in one prompt',
    template: '%s · EXELYN AI',
  },
  description: 'EXELYN AI is a multi-tenant AI app builder. Describe an app, build it with an agent, preview it live in your browser, and push it to GitHub.',
  applicationName: 'EXELYN AI',
  icons: {
    icon: [
      { url: '/exelyn-icon.svg', type: 'image/svg+xml' },
      { url: '/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    shortcut: '/favicon-32.png',
    apple: '/apple-touch-icon.png',
  },
  manifest: '/manifest.webmanifest',
  openGraph: {
    title: 'EXELYN AI — Build, preview, and ship in one prompt',
    description: 'Describe an app. EXELYN AI writes the code, previews it in the cloud, and pushes it to your GitHub repository.',
    siteName: 'EXELYN AI',
    type: 'website',
  },
}

// Editorial serif for the workspace greeting: Newsreader is the closest free
// stand-in for the Copernicus-like face used across the app's welcome line.
const editorial = Newsreader({
  subsets: ['latin'],
  weight: ['400', '500'],
  style: ['normal', 'italic'],
  display: 'swap',
  variable: '--font-editorial',
})

export const viewport: Viewport = {
  themeColor: '#050507',
  colorScheme: 'dark',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head />
      <body className={`bg-[#050507] text-zinc-100 min-h-screen antialiased ${editorial.variable}`}>
        <I18nProvider>
          <AuthProvider>
            <GlobalSettingsProvider>
              <Header />
              <main>{children}</main>
            </GlobalSettingsProvider>
          </AuthProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
