/** @type {import('next').NextConfig} */
const nextConfig = {
  devIndicators: false,
  allowedDevOrigins: ['work-1-fjozxnczpmogrout.prod-runtime.all-hands.dev', 'work-2-fjozxnczpmogrout.prod-runtime.all-hands.dev'],
  distDir: process.env.NEXT_DIST_DIR || '.next',
  reactStrictMode: true,
  productionBrowserSourceMaps: false,
  poweredByHeader: false,
  experimental: {
    optimizeCss: false,
    scrollRestoration: true,
  },
  serverExternalPackages: ['e2b', 'octokit', '@octokit/rest', '@prisma/client'],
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
