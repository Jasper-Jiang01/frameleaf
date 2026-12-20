import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { openPencil } from '@open-pencil/core/node/vite'

export default defineConfig({
  plugins: [vue(), openPencil()],
  build: { target: 'esnext' }
})
