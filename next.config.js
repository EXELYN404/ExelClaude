/** @type {import('next').NextConfig} */
const extraDevOrigins = (process.env.ALLOWED_DEV_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const nextConfig = {
  devIndicators: false,
  allowedDevOrigins: ['*.prod-runtime.all-hands.dev', '*.all-hands.dev', ...extraDevOrigins],
  distDir: process.env.NEXT_DIST_DIR || '.next',
  reactStrictMode: true,
  productionBrowserSourceMaps: false,
  poweredByHeader: false,
  experimental: {
    optimizeCss: false,
    scrollRestoration: true,
  },
  serverExternalPackages: ['octokit', '@octokit/rest', '@prisma/client', 'esbuild'],
  /**
   * WebContainers need SharedArrayBuffer, which browsers only expose to
   * cross-origin isolated documents. Scoped to the workspace routes so the
   * marketing site, login and API keep their normal (non-isolated) behaviour.
   */
  async headers() {
    const crossOriginIsolation = [
      { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
      { key: 'Cross-Origin-Embedder-Policy', value: 'credentialless' },
    ];

    return [
      { source: '/app', headers: crossOriginIsolation },
      { source: '/:projectId/chat', headers: crossOriginIsolation },
      { source: '/:projectId/chat/:path*', headers: crossOriginIsolation },
    ];
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'avatars.githubusercontent.com' },
      { protocol: 'https', hostname: '*.supabase.co' },
    ],
  },
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        path: false,
        os: false,
      };
    }
    return config;
  },
};

module.exports = nextConfig;
