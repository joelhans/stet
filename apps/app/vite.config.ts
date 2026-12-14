import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import tauri from './src-tauri/tauri.conf.json' with { type: 'json' }

// The version a session recording names, so a replay knows which prompts it ran against.
const { version } = tauri

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { 'import.meta.env.STET_VERSION': JSON.stringify(version) },
  // The dev server listens on loopback only (package.json, .amp/services.yaml):
  // CVE-2026-140097 is exploited against Vite dev servers reachable from the
  // network. Besides localhost it answers only Amp's orb portals.
  server: {
    allowedHosts: ['.onamp.dev'],
  },
})
