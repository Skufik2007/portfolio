import path from 'node:path';
import { defineConfig, type Plugin } from 'vitest/config';
import { createSavesHandler } from './tools/saves/savesApi.ts';

/** Сохранения в папке saves/ проекта (переживают смену браузера и очистку данных сайта). */
function savesPlugin(): Plugin {
  const handler = createSavesHandler(path.resolve(import.meta.dirname, 'saves'));
  return {
    name: 'zona-saves',
    configureServer(server) {
      server.middlewares.use((req, res, next) => void handler(req, res, next));
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => void handler(req, res, next));
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [savesPlugin()],
  server: {
    port: 5173,
    host: '127.0.0.1',
    open: false,
    // Сборки и сохранения не должны перезагружать открытую игру
    watch: { ignored: ['**/saves/**', '**/dist/**', '**/.play/**', '**/.play-next/**', '**/release/**'] },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 3000,
    assetsInlineLimit: 0,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    environment: 'node',
  },
});
