// Bundle explicitly requested, already installed packages. Never load the
// target project's Vite config, env files, package scripts or app entry.
import { build } from 'vite'
import { resolve } from 'node:path'
import { writeFile } from 'node:fs/promises'

const [directory, ...names] = process.argv.slice(2)
if (!directory || !names.length)
  throw Error('用法：npm run vue:deps -- <已安装依赖的项目目录> <包名> [更多包名]')
const root = resolve(directory)
const shared = [
  'vue',
  'vue-router',
  'pinia',
  'react',
  'react/jsx-runtime',
  'react/jsx-dev-runtime',
  'react-dom',
  'react-dom/client'
]
const modules = Object.create(null)
for (const name of new Set(names)) {
  if (!/^@?[a-z0-9_][\w.-]*(?:\/[a-z0-9_][\w.-]*)*$/i.test(name) || shared.includes(name))
    throw Error('请输入额外的 npm 包名或子路径，当前参数为 ' + name)
  const entry = resolve(root, '__frameleaf_dependency__.mjs')
  const result = await build({
    root,
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: 'warn',
    define: { 'process.env.NODE_ENV': '"production"' },
    css: { postcss: { plugins: [] } },
    plugins: [
      {
        name: 'frameleaf-dependency',
        enforce: 'pre',
        async resolveId(id) {
          if (id !== entry) return
          const resolved = await this.resolve(name, resolve(root, 'index.html'), { skipSelf: true })
          if (!resolved || resolved.external) throw Error('在 ' + root + ' 未找到 ' + name)
          return resolved.id
        }
      }
    ],
    build: {
      write: false,
      copyPublicDir: false,
      lib: { entry, formats: ['es'], fileName: 'dependency' },
      rolldownOptions: { external: shared, output: { codeSplitting: false } }
    }
  })
  const files = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output)
  const scripts = files.filter((f) => f.type === 'chunk')
  if (scripts.length > 1) throw Error(name + ' 含额外的脚本分块，无法在预览中加载')
  modules[name] = {
    js: scripts[0]?.code ?? 'export default {}',
    css: files
      .filter((f) => f.type === 'asset' && f.fileName.endsWith('.css'))
      .map((f) => f.source)
      .join('\n')
  }
}
const body = JSON.stringify({ format: 'frameleaf-deps-v1', modules })
if (Buffer.byteLength(body) > 20 * 1024 * 1024) throw Error('依赖包超过 20 MB，请减少依赖')
const output = resolve('frameleaf-deps.json')
await writeFile(output, body, { flag: 'wx' })
console.log('预览依赖已写入 ' + output)
