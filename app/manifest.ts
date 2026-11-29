import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'EXELYN AI',
    short_name: 'EXELYN',
    description: 'Multi-tenant AI app builder powered by GitHub, Supabase, and Vercel.',
    start_url: '/app',
    display: 'standalone',
    background_color: '#050507',
    theme_color: '#050507',
    icons: [
      { src: '/exelyn-icon.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: '/favicon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/favicon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  };
}
