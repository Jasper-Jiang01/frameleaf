import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { openPencil } from '@open-pencil/core/node/vite'

export default defineConfig({
  plugins: [vue(), openPencil()],
  // Discover lazy editor/runtime dependencies before the first project import.
  optimizeDeps: {
    include: [
      '@open-pencil/core/runtime-assets/install',
      '@vue/compiler-sfc',
      'sucrase',
      'es-module-lexer/js'
    ]
  },
  build: { target: 'esnext' }
})
