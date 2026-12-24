import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import node from '@astrojs/node';

// https://astro.build/config
// Server output so middleware can attach security headers on every Node response.
// Pages are light Astro shells around React islands; SSR cost is negligible.
export default defineConfig({
  output: 'server',
  // Spaces between inline elements follow HTML, as the templates are written.
  compressHTML: true,
  adapter: node({
    mode: 'standalone',
  }),
  integrations: [react()],
  vite: {
    plugins: [tailwindcss()],
    // The browsers Tailwind 4 supports. Without this, minifying drops prefixes Safari needs.
    build: { cssTarget: ['chrome111', 'edge111', 'firefox128', 'safari16.4', 'ios16.4'] },
    optimizeDeps: {
      // Astro looks for dependencies in every .tsx file. The tests import msw/node, which has no
      // browser build: the scan failed and no page of `astro dev` ever started its scripts.
      entries: ['!src/**/*.test.tsx', '!src/test/**'],
    },
    ssr: {
      noExternal: ['@radix-ui/*'],
    },
  },
});
