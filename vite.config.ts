import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { cloudflare } from '@cloudflare/vite-plugin'

export default defineConfig({
  base: '/coverage/',
  plugins: [react(), cloudflare()],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1250,
    // Cache the renderer independently of site, data and model updates.
    rolldownOptions: { output: { codeSplitting: { groups: [
      {name:'maplibre',test:/node_modules\/maplibre-gl\//},
    ] } } },
    sourcemap: false,
  },
  worker: { format: 'es' },
})
