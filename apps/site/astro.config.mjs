import { defineConfig } from 'astro/config'
import tailwindcss from '@tailwindcss/vite'

// Fully static: `astro build` writes plain HTML, CSS and assets to dist/,
// which the Dockerfile serves with Caddy. No server runtime, no storage.
export default defineConfig({
  output: 'static',
  vite: { plugins: [tailwindcss()] },
})
