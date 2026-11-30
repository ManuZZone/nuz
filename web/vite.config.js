import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
export default defineConfig({
  plugins: [tailwindcss(), sveltekit()],
  server: {
    allowedHosts: ['application.localhost', 'workspace.localhost'],
    fs: {allow: [new URL('.', import.meta.url).pathname]},
    hmr: { clientPort: 80 },
    proxy: {
      '/api': 'http://127.0.0.1:18080',
      '/__workspace': 'http://127.0.0.1:18080',
    },
  },
});
