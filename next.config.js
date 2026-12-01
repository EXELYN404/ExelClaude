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
  serverExternalPackages: ['octokit', '@octokit/rest', '@prisma/client', 'esbuild', '@vercel/sandbox'],
  /**
   * No COOP/COEP: the preview iframe is served by the sandbox through our own
   * proxy route, so cross-origin isolation is no longer needed and the strict
   * embedder policy (which blocked third-party frames and service workers) is
   * gone with it.
   */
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
