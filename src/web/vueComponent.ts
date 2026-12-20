import {
  compileScript,
  compileStyle,
  compileTemplate,
  parse,
  type SFCDescriptor
} from '@vue/compiler-sfc'
import type { Layer } from './render'
import type { StyleIndex } from './styleSource'

export type TemplateTarget = Pick<
  Layer,
  'path' | 'tag' | 'from' | 'to' | 'line' | 'inline' | 'classAttr' | 'classBound' | 'text' | 'bound'
>
type ComponentContext = {
  path: string
  text: string
  id: string
  targets: Map<string, TemplateTarget>
  style: StyleIndex
  css: (text: string, path: string) => string
  asset: (ref: string, path: string) => string
  resolve: (ref: string, path: string) => string
  files: Map<string, string>
}

function descriptor(text: string, path: string) {
  const result = parse(text, { filename: path, sourceMap: false })
  if (result.errors.length) throw result.errors[0]
  return result.descriptor
}

// Source locations always refer to the unmodified SFC. Only the preview copy
// gains attributes, so v-for instances point back to the same template range.
function instrument(d: SFCDescriptor, c: ComponentContext) {
  const { path, text, targets } = c
  const changes: { from: number; to: number; insert: string }[] = []
  type Nodes = NonNullable<NonNullable<SFCDescriptor['template']>['ast']>['children']
  function visit(nodes: Nodes) {
    for (const node of nodes) {
      if (node.type !== 1) continue
      if (node.tagType === 0) {
        const from = node.loc.start.offset
        const start = from + 1 + node.tag.length
        const to = text.indexOf('>', node.props.at(-1)?.loc.end.offset ?? start) + 1
        if (!to) throw Error('请补全模板标签')
        const id = String(targets.size)
        const layer: TemplateTarget = {
          path,
          from,
          to,
          tag: node.tag.toLowerCase(),
          line: node.loc.start.line
        }
        changes.push({ from: start, to: start, insert: ' data-fl-template="' + id + '"' })
        const child = node.children[0]
        if (node.children.length === 1 && child.type === 2) {
          layer.text = {
            from: child.loc.start.offset,
            to: child.loc.end.offset,
            value: child.content
          }
        } else if (!node.children.length && !node.isSelfClosing && text.startsWith('</', to)) {
          layer.text = { from: to, to, value: '' }
        }
        for (const prop of node.props) {
          if (prop.type === 7) {
            if (prop.name === 'bind' && (!prop.arg || prop.arg.loc.source === 'style'))
              layer.bound = true
            if (prop.name === 'bind' && (!prop.arg || prop.arg.loc.source === 'class'))
              layer.classBound = true
            if (['text', 'html'].includes(prop.name)) layer.text = undefined
            continue
          }
          if (!prop.value) continue
          if (prop.name === 'class') {
            layer.classAttr = {
              from: prop.loc.start.offset,
              to: prop.loc.end.offset,
              value: prop.value.content,
              attr: 'class'
            }
          }
          if (prop.name === 'style') {
            layer.inline = {
              from: prop.loc.start.offset,
              to: prop.loc.end.offset,
              css: prop.value.content
            }
          }
          if (['poster', 'src'].includes(prop.name)) {
            const value = c.asset(prop.value.content, path)
            if (value)
              changes.push({
                from: prop.value.loc.start.offset,
                to: prop.value.loc.end.offset,
                insert: JSON.stringify(value)
              })
          }
        }
        targets.set(id, layer)
      }
      visit(node.children)
    }
  }
  visit(d.template?.ast?.children ?? [])
  let result = text
  for (const { from, to, insert } of changes.sort((a, b) => b.from - a.from))
    result = result.slice(0, from) + insert + result.slice(to)
  return result
}

export function component(c: ComponentContext) {
  const { path, text, id, files } = c
  const original = descriptor(text, path)
  const d = descriptor(instrument(original, c), path)
  if (d.template?.src || d.script?.src || (d.template?.lang && d.template.lang !== 'html'))
    throw Error('预览需要内嵌 HTML 模板和脚本')
  const scoped = d.styles.some((s) => s.scoped)
  const styles = original.styles.map((block) => {
    if (block.module || (block.lang && block.lang !== 'css'))
      throw Error('此样式需要 CSS Modules 或预处理器，请在本地工程运行')
    const file = block.src ? c.resolve(block.src, path) : path
    const content = block.src ? files.get(file)! : block.content
    const marked = c.style.annotate(
      content,
      file,
      block.src ? 0 : block.loc.start.offset,
      false,
      block.scoped ? id : undefined
    )
    const result = compileStyle({
      source: c.css(marked, file),
      filename: path,
      id,
      scoped: block.scoped
    })
    if (result.errors.length) throw result.errors[0]
    return result.code
  })
  const options = { id, filename: path, scoped, transformAssetUrls: false, isProd: true }
  const script =
    d.script || d.scriptSetup
      ? compileScript(d, {
          id,
          genDefaultAs: '__fl_component',
          isProd: true,
          inlineTemplate: !!d.scriptSetup,
          templateOptions: options,
          sourceMap: false,
          fs: { fileExists: (key) => files.has(key), readFile: (key) => files.get(key) }
        })
      : null
  let code = script?.content ?? 'const __fl_component = {}'
  if (!d.scriptSetup && d.template) {
    const template = compileTemplate({
      ...options,
      source: d.template.content,
      compilerOptions: { bindingMetadata: script?.bindings }
    })
    if (template.errors.length) throw template.errors[0]
    code +=
      '\n' +
      template.code.replace('export function render', 'function __fl_render') +
      '\n__fl_component.render=__fl_render'
  }
  if (scoped) code += '\n__fl_component.__scopeId=' + JSON.stringify(id)
  code += '\nexport default __fl_component'
  return { code, styles, ts: (d.scriptSetup ?? d.script)?.lang === 'ts' }
}
