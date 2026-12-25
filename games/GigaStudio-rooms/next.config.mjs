/** @type {import('next').NextConfig} */
const nextConfig = {
  // Performance optimizations
  env: {
    NEXT_TELEMETRY_DISABLED: "1",
    SWC_CACHE: "1",
    WEBPACK_CACHE: "memory",
    // админ-меню (F2): пустое значение подставляется при сборке, и меню вырезается целиком
    NEXT_PUBLIC_ADMIN: process.env.NEXT_PUBLIC_ADMIN ?? "",
  },
  // статическая сборка для Яндекс Игр: папка out/ с index.html в корне.
  // Серверные rewrites/headers с экспортом несовместимы и убраны:
  // встраивание во фрейм обеспечивает сама платформа
  output: "export",
  // относительные пути к ресурсам: на платформе игра открывается из подпапки
  // только в сборке: в dev относительный префикс ломает клиентский рантайм Next
  assetPrefix: process.env.NODE_ENV === "production" ? "." : undefined,
  typescript: {
    ignoreBuildErrors: false,
  },
  distDir: ".next",
  trailingSlash: true,
  // Build optimization
  experimental: {
    // Modern experimental features for Next.js 15
  },
  // Cache optimization
  onDemandEntries: {
    maxInactiveAge: 60 * 1000,
    pagesBufferLength: 2,
  },
  // корень — папка проекта; root: "/" из облачной среды ломал
  // слежение за файлами на Windows
  turbopack: { root: import.meta.dirname },
  webpack: (config) => {
    config.resolve.fallback = {
      ...config.resolve.fallback,
      canvas: false,
      encoding: false,
    };
    config.watchOptions = {
      poll: 1000,
      aggregateTimeout: 300,
      ignored: /node_modules/,
    };
    return config;
  },
  images: {
    // при экспорте нет сервера для оптимизации картинок
    unoptimized: true,
    remotePatterns: [],
  },
};

export default nextConfig;
