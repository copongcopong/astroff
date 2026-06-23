import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import loroSync from '@astroff/loro-sync';

export default defineConfig({
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  vite: {
    plugins: [...tailwindcss()],
  },
  integrations: [
    loroSync({ dbPath: './data/app.db' }),
  ],
});
