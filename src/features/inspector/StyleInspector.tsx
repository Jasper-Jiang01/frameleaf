import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { CodeXml, ArrowUpRight, Users, Focus, MousePointer2 } from 'lucide-react'
import type { Layer } from '../../web/render'
import { isLocal, normalize, type Fields, type Property, type Scope } from '../../web/styleSource'
import { tailwindProperties } from '../../web/tailwindSource'
import { groups } from '../../web/inspectorGroups'
import { filename } from '../../web/project'
import './StyleInspector.css'

const wideProps = new Set<Property>([
  'background-color',
  'color',
  'padding',
  'margin',
  'grid-template-columns',
  'border',
  'box-shadow',
  'text-align'
])

export function StyleInspector({
  visual,
  tailwind,
  layer,
  fields,
  entry,
  size,
  ready,
  onChange,
  onPreview,
  onScopeChange,
  onHistory,
  onText,
  onLocate,
  onCancel
}: {
  visual: boolean
  tailwind?: boolean
  layer: Layer
  fields: Fields
  entry: string
  size: { width: number; height: number }
  ready: boolean
  onChange: (name: Property, value: string, scope: Scope) => void
  onPreview: (name: Property, value: string) => void
  onScopeChange: (scope: Scope) => void
  onHistory: (redo: boolean) => void
  onText: (value: string) => void
  onLocate: (name?: Property) => void
  onCancel: () => void
}) {
  const [scope, setScope] = useState<Scope>('auto')
  const [focus, setFocus] = useState<Property>('width')
  const [warning, setWarning] = useState('')
  const [draft, setDraft] = useState<{ name: Property; value: string; picker: boolean }>()
  const [textDraft, setTextDraft] = useState<string>()
  const draftRef = useRef<{ name: Property; value: string; picker: boolean } | undefined>(undefined)
  const textDraftRef = useRef<string | undefined>(undefined)

  useEffect(() => {
    onScopeChange(scope)
  }, [scope, onScopeChange])

  useEffect(() => {
    setScope('auto')
    setWarning('')
    setFocus('width')
    draftRef.current = undefined
    textDraftRef.current = undefined
    setDraft(undefined)
    setTextDraft(undefined)
  }, [layer.id, entry])

  const isolatedBlocked = scope === 'isolate' && (layer.instances ?? 1) > 1
  const field = fields[focus]
  const local = isLocal(field, scope)
  const b = field.block
  const location =
    tailwind &&
    scope !== 'inline' &&
    (!b || b.inline !== undefined) &&
    layer.classAttr &&
    tailwindProperties.has(focus)
      ? filename(entry) + ' · Tailwind ' + layer.classAttr.attr
      : !b || b.inline !== undefined
        ? filename(entry) + ' · 行内样式'
        : filename(b.path) + ' · ' + b.selector
  const shared = Object.values(fields).some((f) => f.shared)

  function visible(prop: Property) {
    const display = fields.display.computed
    if (prop === 'grid-template-columns') return display.includes('grid')
    if (prop === 'flex-direction') return display.includes('flex')
    if (prop === 'align-items' || prop === 'justify-content') return /flex|grid/.test(display)
    if (prop === 'top' || prop === 'left') return fields.position.computed !== 'static'
    return true
  }

  function swatch(name: Property) {
    const rgb = fields[name].computed.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/)
    return rgb
      ? '#' +
          rgb
            .slice(1)
            .map((s) => Number(s).toString(16).padStart(2, '0'))
            .join('')
      : '#000000'
  }

  function begin(name: Property) {
    setFocus(name)
    setWarning('')
  }

  function undoShortcut(e: KeyboardEvent<HTMLDivElement>) {
    if (
      (e.metaKey || e.ctrlKey) &&
      ['z', 'y'].includes(e.key.toLowerCase()) &&
      !draft &&
      textDraft === undefined
    ) {
      e.preventDefault()
      onHistory(e.shiftKey || e.key.toLowerCase() === 'y')
    }
  }

  function edit(name: Property, value: string, picker = false) {
    begin(name)
    const next = { name, value, picker }
    draftRef.current = next
    setDraft(next)
    try {
      onPreview(name, normalize(name, value))
    } catch {
      onCancel()
    }
  }

  function commit(name: Property, explicitValue?: string) {
    const cur = draftRef.current
    const input =
      explicitValue !== undefined
        ? explicitValue
        : cur?.name === name
          ? cur.value
          : undefined
    if (input === undefined) return
    draftRef.current = undefined
    setDraft(undefined)
    onCancel()
    if (isolatedBlocked) {
      setWarning(
        '当前元素来自共享模板（本页共 ' +
          layer.instances +
          ' 个实例），无法仅修改单个实例，已停止写入。'
      )
      return
    }
    try {
      const value = normalize(name, input)
      if (value !== fields[name].css) onChange(name, value, scope)
    } catch (err) {
      setWarning((err as Error).message)
    }
  }

  function commitText() {
    const cur = textDraftRef.current
    if (cur === undefined) return
    textDraftRef.current = undefined
    setTextDraft(undefined)
    if (isolatedBlocked) {
      setWarning(
        '当前元素来自共享模板（本页共 ' +
          layer.instances +
          ' 个实例），无法仅修改单个实例，已停止写入。'
      )
      return
    }
    onText(cur)
  }

  function cancel(el: HTMLElement) {
    draftRef.current = undefined
    textDraftRef.current = undefined
    setDraft(undefined)
    setTextDraft(undefined)
    onCancel()
    el.blur()
  }

  function step(e: KeyboardEvent<HTMLInputElement>, name: Property, sign: number) {
    const el = e.currentTarget
    const match = el.value.match(/^(-?(?:\d+\.?\d*|\.\d+))([a-z%]*)$/i)
    if (!match) return
    e.preventDefault()
    const delta = name === 'opacity' && !match[2] ? 0.05 : e.shiftKey ? 10 : 1
    const next = String(Number((Number(match[1]) + sign * delta).toFixed(3))) + match[2]
    edit(name, next, false)
  }

  return (
    <div className="styleInspector" aria-busy={!ready} onKeyDown={undoShortcut}>
      <div className="head">
        <div className="elementName">
          {visual ? <MousePointer2 /> : <CodeXml />}
          <strong title={layer.name}>
            {visual && layer.caption ? layer.caption : layer.name}
          </strong>
          <button onClick={() => onLocate()} title={entry + ' · 第 ' + layer.line + ' 行'}>
            {visual ? '定位源码' : layer.tag}
            <ArrowUpRight />
          </button>
        </div>
        {layer.path && (
          <div className="context">
            {layer.path} · L{layer.line}
          </div>
        )}
        {(layer.instances ?? 0) > 1 && (
          <div className="hint">
            本页有 {layer.instances} 个实例共用这段模板，改动将一起生效。
          </div>
        )}
        {layer.bound && <div className="hint">动态样式请在模板或脚本中修改。</div>}
        <div className="scopes" aria-label="样式写入范围">
          <button
            aria-pressed={scope === 'auto'}
            onClick={() => setScope('auto')}
            title={layer.path ? '共享时写入当前模板' : '优先写入独立规则，共享时仅修改当前元素'}
          >
            <Focus />
            自动
          </button>
          <button
            aria-pressed={scope === 'inline'}
            onClick={() => setScope('inline')}
            title="写入当前元素的 style 属性"
          >
            <MousePointer2 />
            {layer.path ? (visual ? '当前模板' : '模板行内') : '仅此元素'}
          </button>
          <button
            aria-pressed={scope === 'rule'}
            onClick={() => setScope('rule')}
            title="修改生效规则，可能影响多个元素"
          >
            <Users />
            {visual ? '共享样式' : '原规则'}
          </button>
          {(layer.instances ?? 0) > 1 && (
            <button
              aria-pressed={scope === 'isolate'}
              onClick={() => setScope('isolate')}
              title="尝试仅修改这一个组件实例（若无法隔离将阻止写入）"
            >
              <Focus />
              仅此实例
            </button>
          )}
        </div>
        {isolatedBlocked && (
          <div className="hint" role="alert">
            无法仅修改共享模板中的单个实例（本页共 {layer.instances} 个）。如需单独样式，请在代码中通过
            props 或独立样式区分；全部一起改请切回「{visual ? '当前模板' : '模板行内'}」或「
            {visual ? '共享样式' : '原规则'}」。
          </div>
        )}
        <div className="origin">
          <button
            onClick={() => onLocate(focus)}
            title={[field.block?.context, location].filter(Boolean).join(' ')}
          >
            <span>{location}</span>
            <ArrowUpRight />
          </button>
          <small>{local ? '写入行内' : '写入规则'}</small>
        </div>
        {field.block?.context && <div className="context">{field.block.context}</div>}
        {shared && scope !== 'inline' && (
          <div className="hint">
            {scope === 'rule' ? '共享规则的改动会影响其他匹配元素。' : '共享样式默认写入行内。'}
            {field.shared && field.matches ? <span> 本页匹配 {field.matches} 个。</span> : null}
          </div>
        )}
        {warning && <div role="alert">{warning}</div>}
      </div>

      {layer.text && (
        <section className="content">
          <label>
            文本内容
            <input
              aria-label="文本内容"
              value={textDraft ?? layer.text.value}
              onChange={(e) => {
                textDraftRef.current = e.target.value
                setTextDraft(e.target.value)
              }}
              onBlur={commitText}
              onKeyDown={(e) => {
                if (e.key === 'Escape') cancel(e.currentTarget)
                else if (e.key === 'Enter' && !e.nativeEvent.isComposing) commitText()
              }}
            />
          </label>
        </section>
      )}

      <div className="boxModel" aria-label="盒模型摘要">
        <button type="button" title="外边距 margin" onClick={() => begin('margin')}>
          <small>M</small>
          <span>{fields.margin.css || '0'}</span>
        </button>
        <button type="button" title="内边距 padding" onClick={() => begin('padding')}>
          <small>P</small>
          <span>{fields.padding.css || '0'}</span>
        </button>
        {/flex|grid/.test(fields.display.computed) && (
          <button type="button" title="间距 gap" onClick={() => begin('gap')}>
            <small>Gap</small>
            <span>{fields.gap.css || '0'}</span>
          </button>
        )}
        <button type="button" title="当前渲染尺寸" onClick={() => begin('width')}>
          <small>尺寸</small>
          <span>
            {Math.round(size.width)}×{Math.round(size.height)}
          </span>
        </button>
      </div>

      {groups.map((group) => (
        <section key={group.title}>
          <h4>
            {group.title}
            {group.title === '尺寸与外观' && (
              <small>
                {Math.round(size.width)} × {Math.round(size.height)} px
              </small>
            )}
          </h4>
          <div className="fields">
            {group.items.map(([name, label, options]) =>
              visible(name) ? (
                <div
                  key={name}
                  className={'control' + (wideProps.has(name) ? ' wide' : '')}
                  title={name + ' · 计算值 ' + fields[name].computed}
                >
                  <span>{label}</span>
                  {options ? (
                    <select
                      aria-label={label}
                      value={fields[name].css}
                      onFocus={() => begin(name)}
                      onChange={(e) => commit(name, e.target.value)}
                    >
                      {!options.includes(fields[name].css) && (
                        <option value={fields[name].css}>{fields[name].css}</option>
                      )}
                      {options.map((value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <>
                      {(name === 'background-color' || name === 'color') && (
                        <input
                          type="color"
                          aria-label={label + '取色'}
                          value={draft?.name === name && draft.picker ? draft.value : swatch(name)}
                          onFocus={() => begin(name)}
                          onInput={(e) => edit(name, (e.target as HTMLInputElement).value, true)}
                          onChange={(e) => commit(name, e.target.value)}
                        />
                      )}
                      <input
                        type="text"
                        autoComplete="off"
                        spellCheck={false}
                        aria-label={label}
                        data-property={name}
                        value={draft?.name === name ? draft.value : fields[name].css}
                        onFocus={() => begin(name)}
                        onChange={(e) => edit(name, e.target.value, false)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing) commit(name)
                          else if (e.key === 'Escape') cancel(e.currentTarget)
                          else if (e.key === 'ArrowUp') step(e, name, 1)
                          else if (e.key === 'ArrowDown') step(e, name, -1)
                        }}
                        onBlur={() => commit(name)}
                      />
                    </>
                  )}
                </div>
              ) : null
            )}
          </div>
        </section>
      ))}
    </div>
  )
}
