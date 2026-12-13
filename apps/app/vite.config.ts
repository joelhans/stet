import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import tauri from './src-tauri/tauri.conf.json' with { type: 'json' }

// The version a session recording names, so a replay knows which prompts it ran against.
const { version } = tauri

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { 'import.meta.env.STET_VERSION': JSON.stringify(version) },
  server: {
    allowedHosts: true,
  },
})
