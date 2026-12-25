import { isHtml, isReact, isVue, type Project } from './project'
import { hasTailwind } from './tailwindSource'

export interface DiagnosticItem {
  level: 'ok' | 'warn' | 'block'
  title: string
  detail: string
}

export interface ProjectReport {
  framework: 'Vue 3' | 'React' | 'HTML + CSS'
  styling: string[]
  needsBridge: boolean
  missingDeps: string[]
  items: DiagnosticItem[]
}

const vueBuiltins = new Set(['vue', 'vue-router', 'pinia', '@vue/devtools-api'])
const reactBuiltins = new Set([
  'react',
  'react-dom',
  'react-dom/client',
  'react/jsx-runtime',
  'react/jsx-dev-runtime'
])

function extractBareImports(code: string): string[] {
  const found: string[] = []
  const re =
    /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g
  for (const match of code.matchAll(re)) {
    const spec = match[1] || match[2]
    if (!spec || /^(\.\.?\/|[@~]?\/|https?:|data:)/.test(spec)) continue
    // Ignore CSS package imports handled by Tailwind synthesizer.
    if (/^tailwindcss(\/|$)/.test(spec)) continue
    found.push(spec)
  }
  return found
}

export function requiresServer(path: string, text: string) {
  return (
    /(?:import\s*(?:[^'";]*?\sfrom\s*)?|require\s*\(\s*|import\s*\(\s*)['"](?:next\/(?:headers|server)|server-only|node:(?:fs|child_process)(?:\/promises)?)['"]/.test(
      text
    ) ||
    /^\s*['"]use server['"]/m.test(text) ||
    (/(?:^|\/)app\/(?:[^/]+\/)*(?:page|layout)\.[jt]sx?$/.test(path) &&
      /\bexport\s+default\s+async\b/.test(text))
  )
}

// Fast read-only static scan of imported project files so designers see what is
// editable, preview-only, or blocked before running any untrusted code.
export function diagnoseProject(project: Project, loadedDeps?: Set<string>): ProjectReport {
  const framework: ProjectReport['framework'] = project.vue
    ? 'Vue 3'
    : project.react
      ? 'React'
      : 'HTML + CSS'
  const builtins = project.vue ? vueBuiltins : project.react ? reactBuiltins : new Set<string>()
  const tailwind = hasTailwind(project)
  const styling: string[] = []
  if (tailwind) styling.push('Tailwind CSS')

  let cssCount = 0
  let scopedCount = 0
  let preprocessorFiles: string[] = []
  let cssModuleFiles: string[] = []
  let dynamicClassFiles = 0
  let envVarUsage = false
  const serverFiles: string[] = []
  const missingDeps = new Set<string>()

  for (const file of project.sources) {
    const p = file.path
    if (
      /(^|\/)(next|nuxt)\.config\.[cm]?[jt]s$/.test(p) ||
      (/(^|\/)package\.json$/.test(p) && /"(next|nuxt)"\s*:/.test(file.text)) ||
      (/\.(vue|[cm]?[jt]sx?)$/i.test(p) && requiresServer(p, file.text))
    )
      serverFiles.push(p)
    if (/\.module\.css$/i.test(p)) cssModuleFiles.push(p)
    else if (/\.(scss|sass|less|styl)$/i.test(p)) preprocessorFiles.push(p)
    else if (/\.css$/i.test(p)) cssCount++

    if (isVue(p)) {
      if (/<style\b[^>]*\bscoped\b/i.test(file.text)) scopedCount++
      if (/<style\b[^>]*\blang=["'](scss|sass|less|styl)["']/i.test(file.text))
        preprocessorFiles.push(p)
      if (/<style\b[^>]*\bmodule\b/i.test(file.text)) cssModuleFiles.push(p)
      if (/(?::class|v-bind:class)\s*=/.test(file.text)) dynamicClassFiles++
    }
    if (isReact(p)) {
      if (/\bclassName\s*=\s*\{/.test(file.text)) dynamicClassFiles++
    }
    if (project.vue || project.react) {
      if (/\.(vue|[cm]?[jt]sx?)$/i.test(p)) {
        if (/import\.meta\.env\.VITE_/.test(file.text)) envVarUsage = true
        for (const dep of extractBareImports(file.text)) {
          if (/^(?:next\/(?:headers|server)|server-only|node:)/.test(dep)) {
            if (!serverFiles.includes(p)) serverFiles.push(p)
            continue
          }
          if (!builtins.has(dep) && !loadedDeps?.has(dep)) missingDeps.add(dep)
        }
      }
    }
  }

  if (scopedCount) styling.push('Scoped CSS')
  if (cssCount && !tailwind) styling.push('普通 CSS')
  if (!styling.length) styling.push(isHtml(project.entry) ? '内嵌样式' : '普通 CSS')

  const items: DiagnosticItem[] = []
  if (tailwind) {
    items.push({
      level: 'ok',
      title: '已识别 Tailwind CSS',
      detail: '支持零网络预览与静态 class/className 原地原子类读写'
    })
  }
  if (serverFiles.length) {
    items.push({
      level: 'warn',
      title: '检测到服务端运行环境或框架依赖',
      detail:
        serverFiles.slice(0, 3).join('、') + '。浏览器沙箱不运行服务端组件，请连接本地开发服务器。'
    })
  }
  if (missingDeps.size) {
    const list = [...missingDeps]
    items.push({
      level: 'block',
      title: `检测到 ${list.length} 个未内置依赖`,
      detail: `${list.slice(0, 4).join('、')}${list.length > 4 ? ' 等' : ''}。可用依赖打包或本地桥接（npm run bridge）运行`
    })
  }
  if (preprocessorFiles.length) {
    items.push({
      level: 'warn',
      title: `包含预处理器样式（${preprocessorFiles.length} 个文件）`,
      detail: '沙箱暂不编译 Sass/Less，如需预览请使用本地桥接模式'
    })
  }
  if (cssModuleFiles.length) {
    items.push({
      level: 'warn',
      title: `包含 CSS Modules（${cssModuleFiles.length} 个文件）`,
      detail: '沙箱暂不解析 CSS Modules，可在源码中编辑或使用本地桥接'
    })
  }
  if (dynamicClassFiles > 0) {
    items.push({
      level: 'warn',
      title: `${dynamicClassFiles} 个组件含动态类名绑定`,
      detail: '动态绑定元素保持只读以防误写，静态元素可正常可视化编辑'
    })
  }
  if (envVarUsage) {
    items.push({
      level: 'warn',
      title: '检测到自定义环境变量（VITE_*）',
      detail: '隔离沙箱不读取本地 .env，依赖真实接口的页面建议用本地桥接'
    })
  }
  if (!items.length) {
    items.push({
      level: 'ok',
      title: '工程结构完全兼容沙箱编辑',
      detail: '可直接启用预览、双向编辑样式并导出最小变更'
    })
  }

  return {
    framework,
    styling,
    needsBridge: !!(
      serverFiles.length ||
      preprocessorFiles.length ||
      cssModuleFiles.length ||
      missingDeps.size ||
      envVarUsage
    ),
    missingDeps: [...missingDeps],
    items
  }
}
