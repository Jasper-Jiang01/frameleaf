import { build, defineConfig, type Plugin } from 'vite'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import vue from '@vitejs/plugin-vue'
import react from '@vitejs/plugin-react'
import { openPencil } from '@open-pencil/core/node/vite'

const require = createRequire(import.meta.url)

// Bundle React 19 + ReactDOM Client + JSX Runtime into one self-contained browser
// ESM string so all three share a single React instance with zero CJS require() calls.
function reactRuntime(): Plugin {
  const virtualId = 'virtual:react-runtime'
  const resolvedId = '\0' + virtualId
  let cached: Promise<string> | undefined
  async function bundleAll() {
    const entryId = resolve('__frameleaf_react_bundle__.js')
    const wrapper = `import React from 'react'
import jsxRuntime from 'react/jsx-runtime'
import ReactDOM from 'react-dom'
import ReactDOMClient from 'react-dom/client'
export { React, jsxRuntime, ReactDOM, ReactDOMClient }`
    const result = await build({
      configFile: false,
      envDir: false,
      publicDir: false,
      logLevel: 'silent',
      define: { 'process.env.NODE_ENV': '"production"' },
      plugins: [
        {
          name: 'frameleaf-react-entry',
          enforce: 'pre',
          resolveId(id) {
            if (id === entryId) return entryId
            if (
              id === 'react' ||
              id === 'react/jsx-runtime' ||
              id === 'react-dom' ||
              id === 'react-dom/client'
            )
              return require.resolve(id)
          },
          load(id) {
            if (id === entryId) return wrapper
          }
        }
      ],
      build: {
        write: false,
        copyPublicDir: false,
        minify: true,
        lib: { entry: entryId, formats: ['es'], fileName: 'runtime' },
        rolldownOptions: { output: { codeSplitting: false } }
      }
    })
    const output = (Array.isArray(result) ? result : [result]).flatMap((r) =>
      'output' in r ? r.output : []
    )
    const chunk = output.find((f) => f.type === 'chunk')
    if (!chunk || chunk.type !== 'chunk') throw Error('Failed to bundle react runtime')
    return `export const reactBundle = ${JSON.stringify(chunk.code)};\n`
  }
  return {
    name: 'frameleaf-react-runtime',
    resolveId(id) {
      if (id === virtualId) return resolvedId
    },
    load(id) {
      if (id !== resolvedId) return
      return (cached ??= bundleAll())
    }
  }
}

function ignoreNodeOnlyPackages(): Plugin {
  const stubId = '\0frameleaf-empty-node-pkg'
  return {
    name: 'frameleaf-ignore-node-only',
    enforce: 'pre',
    resolveId(id) {
      if (id === 'undici') return stubId
    },
    load(id) {
      if (id === stubId) return 'export default {}\n'
    }
  }
}

export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [ignoreNodeOnlyPackages(), react(), vue(), openPencil(), reactRuntime()],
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
