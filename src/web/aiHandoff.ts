import type { Locale } from '../i18n'
import type { BridgePickedElement } from './bridgeClient'
import type { Project } from './project'
import type { Layer } from './render'
import type { Fields, Property } from './styleSource'
import { hasTailwind } from './tailwindSource'
import type { DeferredIntent } from './visualDraft'

export interface CheckItem {
  id: string
  label: string
  done: boolean
}

export interface HandoffInput {
  project: Project
  layer?: Layer
  bridgePicked?: BridgePickedElement
  bridgeMatchedFile?: string
  componentPath: string[]
  fields?: Fields
  route: string
  goal: string
  checks: CheckItem[]
  deferred?: DeferredIntent[]
  stagedEdits?: string[]
  locale?: Locale
}

const keyProps: Property[] = [
  'display',
  'width',
  'height',
  'padding',
  'gap',
  'border-radius',
  'background-color',
  'color',
  'font-size'
]

function sourceSnippet(project: Project, path: string, line: number): string {
  const file = project.sources.find((f) => f.path === path)
  if (!file) return ''
  const lines = file.text.split(/\r?\n/)
  const center = line > 0 ? line : 1
  const start = Math.max(0, center - 4)
  const end = Math.min(lines.length, center + 5)
  return lines
    .slice(start, end)
    .map((text, idx) => `${start + idx + 1}: ${text}`)
    .join('\n')
}

// Build a compact, high-precision handoff prompt for Cursor / Claude Code / Codex so
// developers and designers can delegate visual or logic edits without losing source accuracy.
export function buildAiPrompt(input: HandoffInput): string {
  const {
    project,
    layer,
    bridgePicked,
    bridgeMatchedFile,
    componentPath,
    fields,
    route,
    goal,
    checks,
    deferred,
    stagedEdits,
    locale = 'zh'
  } = input
  const en = locale === 'en'
  const framework = project.vue ? 'Vue 3' : project.react ? 'React' : 'HTML + CSS'
  const styling = hasTailwind(project) ? 'Tailwind CSS' : 'CSS'
  const targetPath = layer?.path ?? (bridgeMatchedFile || project.entry)
  const targetLine = layer?.line ?? bridgePicked?.sourceLine ?? 0

  if (en) {
    const lines: string[] = [
      '# Frameleaf Visual Context for Coding Agent',
      '',
      '## 1. Goal',
      goal.trim() ||
        (stagedEdits?.length
          ? 'Apply the staged visual adjustments cleanly to the source component with minimal diff.'
          : '(Describe the desired visual polish, responsive behavior, or state interaction here)'),
      '',
      '## 2. Exact Source Target',
      `- **Stack**: ${framework} · ${styling}`,
      `- **Target File**: \`${targetPath}\`${targetLine > 0 ? ` (Line ${targetLine})` : ''}`,
      `- **Viewport / Route**: ${project.width} × ${project.height}px · \`${route || '/'}\``
    ]

    if (componentPath.length) {
      lines.push(`- **Component Trail**: \`${componentPath.join(' → ')}\``)
    } else if (bridgePicked?.component) {
      lines.push(`- **Component**: \`${bridgePicked.component}\``)
    }

    if (layer) {
      lines.push(`- **Selected Element**: \`<${layer.tag}>\` ${layer.name}`)
      if ((layer.instances ?? 1) > 1) {
        lines.push(
          `- **Shared Instance Warning**: ${layer.instances} instances on this page share this template; isolate via props or conditional classes if single-instance change is intended.`
        )
      }
      if (layer.classAttr?.helper) {
        lines.push(
          `- **Base Static Classes** (\`${layer.classAttr.helper}\`): \`${layer.classAttr.value}\``
        )
      } else if (layer.classAttr) {
        lines.push(`- **Static Classes**: \`${layer.classAttr.attr}="${layer.classAttr.value}"\``)
      } else if (layer.classBound) {
        lines.push('- **Class Binding**: Dynamic class expression — update inside source logic.')
      }
    } else if (bridgePicked) {
      lines.push(
        `- **Selected Element**: \`<${bridgePicked.tag}>\`${bridgePicked.className ? ` class="${bridgePicked.className}"` : ''}${bridgePicked.text ? ` (${JSON.stringify(bridgePicked.text)})` : ''}`
      )
    }

    if (stagedEdits && stagedEdits.length > 0) {
      lines.push('', '## 3. Staged Visual Edits', ...stagedEdits.map((e) => `- ${e}`))
    }

    if (deferred && deferred.length > 0) {
      lines.push(
        '',
        '## 3. Deferred Visual Intent (Dynamic Code Guard)',
        ...deferred.map(
          (d) =>
            `- \`${d.path}\` L${d.line} \`<${d.tag}>\` (${d.target}) · **${d.label}**: \`${d.before || 'default'}\` → \`${d.after}\` (Reason: ${d.reason})`
        )
      )
    }

    if (fields) {
      const summary: string[] = []
      for (const prop of keyProps) {
        const f = fields[prop]
        if (!f) continue
        const val = f.css || f.computed
        if (!val || val === '0px' || val === 'none' || val === 'auto') continue
        const src =
          f.block && f.block.inline === undefined
            ? ` (${f.block.path} · ${f.block.selector}${f.block.context ? ' · ' + f.block.context : ''})`
            : ''
        summary.push(`  - \`${prop}: ${val}\`${src}`)
      }
      if (summary.length) {
        lines.push('', '## 4. Active Computed Styles', ...summary)
      }
    }

    const snippet = layer || bridgePicked ? sourceSnippet(project, targetPath, targetLine) : ''
    if (snippet) {
      lines.push('', '## 5. Target Source Context', '```', snippet, '```')
    }

    if (checks.length) {
      lines.push(
        '',
        '## 6. Acceptance Checklist',
        ...checks.map((c) => `- [${c.done ? 'x' : ' '}] ${c.label}`)
      )
    }

    lines.push(
      '',
      '## 7. Minimal-Diff Guardrails',
      '- Modify only the smallest necessary code span; preserve comments, formatting, and existing interaction logic.',
      '- Reuse existing Tailwind utilities or CSS design tokens; do not add new dependencies.'
    )

    return lines.join('\n')
  }

  const lines: string[] = [
    '# Frameleaf 前端需求交接上下文',
    '',
    '## 1. 需求目标',
    goal.trim() ||
      (stagedEdits?.length
        ? '请按下方视觉精修记录，以最小 Diff 将变更干净落地到对应组件源码中。'
        : '（请在此补充期望的交互、条件显示或状态行为）'),
    '',
    '## 2. 精确目标位置',
    `- **工程类型**：${framework} · ${styling}`,
    `- **目标文件**：\`${targetPath}\`${targetLine > 0 ? `（第 ${targetLine} 行）` : ''}`,
    `- **当前视口 / 路由**：${project.width} × ${project.height}px · \`${route || '/'}\``
  ]

  if (componentPath.length) {
    lines.push(`- **组件路径**：\`${componentPath.join(' → ')}\``)
  } else if (bridgePicked?.component) {
    lines.push(`- **所属组件**：\`${bridgePicked.component}\``)
  }
  if (layer) {
    lines.push(`- **选中元素**：\`<${layer.tag}>\` ${layer.name}`)
    if ((layer.instances ?? 1) > 1) {
      lines.push(
        `- **复用范围提示**：当前页面有 ${layer.instances} 个实例共用此模板；如需单实例差异，请通过 props 或条件逻辑区分`
      )
    }
    if (layer.classAttr?.helper) {
      lines.push(
        `- **当前基础静态类名**（\`${layer.classAttr.helper}\`）：\`${layer.classAttr.value}\``
      )
    } else if (layer.classAttr) {
      lines.push(`- **当前静态类名**：\`${layer.classAttr.attr}="${layer.classAttr.value}"\``)
    } else if (layer.classBound) {
      lines.push('- **类名绑定**：使用动态类名绑定，请在源码表达式中调整')
    }
  } else if (bridgePicked) {
    lines.push(
      `- **选中元素**：\`<${bridgePicked.tag}>\`${bridgePicked.className ? ` class="${bridgePicked.className}"` : ''}`
    )
  }

  if (stagedEdits && stagedEdits.length > 0) {
    lines.push('', '## 3. 已暂存的视觉微调记录', ...stagedEdits.map((e) => `- ${e}`))
  }

  if (deferred && deferred.length > 0) {
    lines.push(
      '',
      '## 3. 画布待落地的设计意图（动态代码安全降级项）',
      ...deferred.map(
        (d) =>
          `- \`${d.path}\` L${d.line} \`<${d.tag}>\` (${d.target}) · **${d.label}**：\`${d.before || '默认'}\` → \`${d.after}\`（原因：${d.reason}）`
      )
    )
  }

  if (fields) {
    const summary: string[] = []
    for (const prop of keyProps) {
      const f = fields[prop]
      if (!f) continue
      const val = f.css || f.computed
      if (!val || val === '0px' || val === 'none' || val === 'auto') continue
      const src =
        f.block && f.block.inline === undefined
          ? `（${f.block.path} · ${f.block.selector}${f.block.context ? ' · ' + f.block.context : ''}）`
          : ''
      summary.push(`  - \`${prop}: ${val}\`${src}`)
    }
    if (summary.length) {
      lines.push('', '## 4. 当前生效样式参考', ...summary)
    }
  }

  if (layer || bridgePicked) {
    const snippet = sourceSnippet(project, targetPath, targetLine)
    if (snippet) {
      lines.push('', '## 4. 目标源码上下文', '```', snippet, '```')
    }
  }

  if (checks.length) {
    lines.push(
      '',
      '## 5. 验收清单（完成后我将在 Frameleaf 逐项核验）',
      ...checks.map((c) => `- [${c.done ? 'x' : ' '}] ${c.label}`)
    )
  }

  lines.push(
    '',
    '## 6. 修改边界要求',
    '- 仅修改与本需求直接相关的最小代码范围，保留原有注释、格式与已有交互。',
    '- 不引入未安装的第三方依赖；完成后我将回到 Frameleaf 做视觉精修与多断点验收。'
  )

  return lines.join('\n')
}
