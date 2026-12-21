import { defineConfig, type Plugin } from 'vite'
import path from 'path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'

// In sviluppo serve app.html anche su /app/... (in produzione lo fa vercel.json)
function appOperaiDev(): Plugin {
  return {
    name: 'app-operai-dev',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const p = (req.url ?? '').split('?')[0]
        if ((p === '/app' || p.startsWith('/app/')) && !path.extname(p)) req.url = '/app.html'
        next()
      })
    },
  }
}

export default defineConfig({
  plugins: [
    // The React and Tailwind plugins are both required for Make, even if
    // Tailwind is not being actively used – do not remove them
    react(),
    tailwindcss(),
    appOperaiDev(),
  ],
  resolve: {
    alias: {
      // Alias @ to the src directory
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    rollupOptions: {
      // Due ingressi: sito pubblico + app operai (/app/)
      input: {
        main: path.resolve(__dirname, 'index.html'),
        app: path.resolve(__dirname, 'app.html'),
      },
    },
  },

  // File types to support raw imports. Never add .css, .tsx, or .ts files to this.
  assetsInclude: ['**/*.svg', '**/*.csv'],
})
