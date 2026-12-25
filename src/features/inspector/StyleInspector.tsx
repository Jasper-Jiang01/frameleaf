import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { CodeXml, ArrowUpRight, Users, Focus, MousePointer2 } from 'lucide-react'
import type { Layer } from '../../web/render'
import { isLocal, normalize, type Fields, type Property, type Scope } from '../../web/styleSource'
import { tailwindProperties } from '../../web/tailwindSource'
import { tokensForProperty, type DesignTokens } from '../../web/designTokens'
import { groups, propertyLabel } from '../../web/inspectorGroups'
import { filename } from '../../web/project'
import { useI18n } from '../../i18n'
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

function ColorPickerInput({
  label,
  value,
  onFocus,
  onPreviewValue,
  onCommitValue
}: {
  label: string
  value: string
  onFocus: () => void
  onPreviewValue: (val: string) => void
  onCommitValue: (val: string) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const commitRef = useRef(onCommitValue)
  commitRef.current = onCommitValue

  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    const onNativeChange = () => commitRef.current(el.value)
    el.addEventListener('change', onNativeChange)
    return () => el.removeEventListener('change', onNativeChange)
  }, [])

  return (
    <input
      ref={inputRef}
      type="color"
      aria-label={label}
      value={value}
      onFocus={onFocus}
      onChange={(e) => onPreviewValue(e.target.value)}
    />
  )
}

export function StyleInspector({
  visual,
  tailwind,
  tokens,
  layer,
  fields,
  entry,
  size,
  ready,
  onChange,
  onPreview,
  onIdle,
  onScopeChange,
  onHistory,
  onText,
  onLocate,
  onCancel
}: {
  visual: boolean
  tailwind?: boolean
  tokens?: DesignTokens
  layer: Layer
  fields: Fields
  entry: string
  size: { width: number; height: number }
  ready: boolean
  onChange: (name: Property, value: string, scope: Scope) => void
  onIdle: () => void
  onPreview: (name: Property, value: string) => void
  onScopeChange: (scope: Scope) => void
  onHistory: (redo: boolean) => void
  onText: (value: string) => void
  onLocate: (name?: Property) => void
  onCancel: () => void
}) {
  const { locale, t } = useI18n()
  const [scope, setScope] = useState<Scope>('auto')
  const [focus, setFocus] = useState<Property>('width')
  const [warning, setWarning] = useState('')
  const [draft, setDraft] = useState<{ name: Property; value: string; picker: boolean }>()
  const [textDraft, setTextDraft] = useState<string>()
  const draftRef = useRef<{ name: Property; value: string; picker: boolean } | undefined>(undefined)
  const textDraftRef = useRef<string | undefined>(undefined)
  const onScopeChangeRef = useRef(onScopeChange)
  onScopeChangeRef.current = onScopeChange

  useEffect(() => {
    onScopeChangeRef.current(scope)
  }, [scope])

  useEffect(() => {
    setScope('auto')
    setWarning('')
    setFocus('width')
    setComposing(false)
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
      ? filename(entry) +
        (layer.classAttr.helper
          ? ` · Tailwind ${layer.classAttr.helper}()`
          : ' · Tailwind ' + layer.classAttr.attr)
      : !b || b.inline !== undefined
        ? filename(entry) + t(' · 行内样式', ' · inline style')
        : filename(b.path) + ' · ' + b.selector
  const shared = Object.values(fields).some((f) => f.shared)
  const matchingTokens = tokensForProperty(tokens, focus)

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

  const [composing, setComposing] = useState(false)
  const idleCommit = useRef(() => {})
  idleCommit.current = () => {
    if (draft && !draft.picker) {
      // Keep incomplete values editable, e.g. a half-typed calc() or hex color.
      try {
        normalize(draft.name, draft.value)
      } catch {
        return
      }
      commit(draft.name)
    } else if (textDraft !== undefined) commitText()
    else return
    onIdle()
  }
  useEffect(() => {
    if (composing || (!draft && textDraft === undefined)) return
    const timer = window.setTimeout(() => idleCommit.current(), 550)
    return () => window.clearTimeout(timer)
  }, [draft, textDraft, composing, layer.id, entry])

  function commit(name: Property, explicitValue?: string) {
    const cur = draftRef.current
    const input =
      explicitValue !== undefined ? explicitValue : cur?.name === name ? cur.value : undefined
    if (input === undefined) return
    draftRef.current = undefined
    setDraft(undefined)
    onCancel()
    if (isolatedBlocked) {
      setWarning(
        t(
          '当前元素来自共享模板（本页共 ' +
            layer.instances +
            ' 个实例），无法仅修改单个实例，已停止写入。',
          'This element comes from a shared template (' +
            layer.instances +
            ' instances on page). Single-instance isolation is not possible; write blocked.'
        )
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
        t(
          '当前元素来自共享模板（本页共 ' +
            layer.instances +
            ' 个实例），无法仅修改单个实例，已停止写入。',
          'This element comes from a shared template (' +
            layer.instances +
            ' instances on page). Single-instance isolation is not possible; write blocked.'
        )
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
          <strong title={layer.name}>{visual && layer.caption ? layer.caption : layer.name}</strong>
          <button
            onClick={() => onLocate()}
            title={entry + t(' · 第 ' + layer.line + ' 行', ' · Line ' + layer.line)}
          >
            {visual ? t('定位源码', 'Source') : layer.tag}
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
            {t(
              `本页有 ${layer.instances} 个实例共用这段模板，改动将一起生效。`,
              `${layer.instances} instances on this page share this template; edits affect all of them.`
            )}
          </div>
        )}
        {layer.bound && (
          <div className="hint">
            {t(
              '动态样式请在模板或脚本中修改。',
              'Dynamic styles are read-only; edit them in the template or script.'
            )}
          </div>
        )}
        <div className="scopes" aria-label={t('样式写入范围', 'Style write scope')}>
          <button
            aria-pressed={scope === 'auto'}
            onClick={() => setScope('auto')}
            title={
              layer.path
                ? t('共享时写入当前模板', 'Write to current template when shared')
                : t(
                    '优先写入独立规则，共享时仅修改当前元素',
                    'Prefer unique rule; inline override when shared'
                  )
            }
          >
            <Focus />
            {t('自动', 'Auto')}
          </button>
          <button
            aria-pressed={scope === 'inline'}
            onClick={() => setScope('inline')}
            title={t('写入当前元素的 style 属性', 'Write to the element style attribute')}
          >
            <MousePointer2 />
            {layer.path
              ? visual
                ? t('当前模板', 'Template')
                : t('模板行内', 'Template inline')
              : t('仅此元素', 'This element')}
          </button>
          <button
            aria-pressed={scope === 'rule'}
            onClick={() => setScope('rule')}
            title={t(
              '修改生效规则，可能影响多个元素',
              'Edit the matched CSS rule (may affect multiple elements)'
            )}
          >
            <Users />
            {visual ? t('共享样式', 'Shared rule') : t('原规则', 'CSS rule')}
          </button>
          {(layer.instances ?? 0) > 1 && (
            <button
              aria-pressed={scope === 'isolate'}
              onClick={() => setScope('isolate')}
              title={t(
                '尝试仅修改这一个组件实例（若无法隔离将阻止写入）',
                'Isolate this instance only (blocks write if un-isolatable)'
              )}
            >
              <Focus />
              {t('仅此实例', 'This instance')}
            </button>
          )}
        </div>
        {isolatedBlocked && (
          <div className="hint" role="alert">
            {t(
              `无法仅修改共享模板中的单个实例（本页共 ${layer.instances} 个）。如需单独样式，请在代码中通过 props 或独立样式区分；全部一起改请切回「${visual ? '当前模板' : '模板行内'}」或「${visual ? '共享样式' : '原规则'}」。`,
              `Cannot isolate a single instance of a shared template (${layer.instances} on page). Use props or a dedicated class in code, or switch back to "${visual ? 'Template' : 'Template inline'}" / "${visual ? 'Shared rule' : 'CSS rule'}".`
            )}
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
          <small>{local ? t('写入行内', 'Inline') : t('写入规则', 'Rule')}</small>
        </div>
        {tailwind && layer.classAttr?.helper && layer.classBound && (
          <div className="hint">
            {t(
              '仅修改基础静态类，条件分支保持不变',
              'Edits static base classes only; conditional branches stay untouched'
            )}
          </div>
        )}
        {field.block?.context && <div className="context">{field.block.context}</div>}
        {field.block?.context.includes('@media') && (
          <div className="hint" role="status">
            {local
              ? t(
                  '行内修改会作用于所有屏宽。仅修改当前媒体查询，请选择「' +
                    (visual ? '共享样式' : '原规则') +
                    '」。',
                  'Inline edits apply at all widths. Choose ' +
                    (visual ? 'Shared rule' : 'CSS rule') +
                    ' to edit this media query.'
                )
              : t(
                  '仅在该媒体查询生效时修改所有匹配元素。',
                  'Affects matching elements only while this media query applies.'
                )}
          </div>
        )}
        {shared && scope !== 'inline' && (
          <div className="hint">
            {scope === 'rule'
              ? t(
                  '共享规则的改动会影响其他匹配元素。',
                  'Editing a shared rule affects other matching elements.'
                )
              : t('共享样式默认写入行内。', 'Shared styles write inline by default.')}
            {field.shared && field.matches ? (
              <span>
                {t(` 本页匹配 ${field.matches} 个。`, ` Matches ${field.matches} on page.`)}
              </span>
            ) : null}
          </div>
        )}
        {warning && <div role="alert">{warning}</div>}
      </div>

      {layer.text && (
        <section className="content">
          <label>
            {t('文本内容', 'Text content')}
            <input
              aria-label={t('文本内容', 'Text content')}
              value={textDraft ?? layer.text.value}
              onChange={(e) => {
                textDraftRef.current = e.target.value
                setTextDraft(e.target.value)
              }}
              onCompositionStart={() => setComposing(true)}
              onCompositionEnd={(e) => {
                // Firefox can deliver compositionend before the final input event.
                setComposing(false)
                textDraftRef.current = e.currentTarget.value
                setTextDraft(e.currentTarget.value)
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

      <div className="boxModel" aria-label={t('盒模型摘要', 'Box model summary')}>
        <button type="button" title={t('外边距 margin', 'Margin')} onClick={() => begin('margin')}>
          <small>M</small>
          <span>{fields.margin.css || '0'}</span>
        </button>
        <button
          type="button"
          title={t('内边距 padding', 'Padding')}
          onClick={() => begin('padding')}
        >
          <small>P</small>
          <span>{fields.padding.css || '0'}</span>
        </button>
        {/flex|grid/.test(fields.display.computed) && (
          <button type="button" title={t('间距 gap', 'Gap')} onClick={() => begin('gap')}>
            <small>Gap</small>
            <span>{fields.gap.css || '0'}</span>
          </button>
        )}
        <button
          type="button"
          title={t('当前渲染尺寸', 'Rendered size')}
          onClick={() => begin('width')}
        >
          <small>{t('尺寸', 'Size')}</small>
          <span>
            {Math.round(size.width)}×{Math.round(size.height)}
          </span>
        </button>
      </div>

      {Object.values(tokens ?? {}).some((group) => group.length > 0) && (
        <div className="tokenTray" aria-label={t('设计系统 Token', 'Design system tokens')}>
          <small>
            {t('项目 Token', 'Tokens')} · {propertyLabel(focus, locale)}
          </small>
          <div className="tokenPills">
            {matchingTokens.length === 0 && (
              <small>{t('此属性没有匹配的 Token', 'No matching tokens')}</small>
            )}
            {matchingTokens.map((tok) => (
              <button
                key={tok.name}
                type="button"
                className={'tokenPill' + (fields[focus].css === tok.ref ? ' active' : '')}
                title={`${tok.ref} (${tok.value})`}
                onClick={() => commit(focus, tok.ref)}
              >
                {tok.isColor && <i style={{ background: tok.value }} />}
                <span>{tok.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {groups.map((group) => (
        <section key={group.title}>
          <h4>
            {locale === 'en' ? group.enTitle : group.title}
            {group.title === '尺寸与外观' && (
              <small>
                {Math.round(size.width)} × {Math.round(size.height)} px
              </small>
            )}
          </h4>
          <div className="fields">
            {group.items.map(([name, , options]) => {
              const displayLabel = propertyLabel(name, locale)
              return visible(name) ? (
                <div
                  key={name}
                  className={'control' + (wideProps.has(name) ? ' wide' : '')}
                  title={name + t(' · 计算值 ', ' · computed ') + fields[name].computed}
                >
                  <span>{displayLabel}</span>
                  {options ? (
                    <select
                      aria-label={displayLabel}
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
                        <ColorPickerInput
                          label={displayLabel + t('取色', ' color picker')}
                          value={draft?.name === name && draft.picker ? draft.value : swatch(name)}
                          onFocus={() => begin(name)}
                          onPreviewValue={(val) => edit(name, val, true)}
                          onCommitValue={(val) => commit(name, val)}
                        />
                      )}
                      <input
                        type="text"
                        autoComplete="off"
                        spellCheck={false}
                        aria-label={displayLabel}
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
                        onCompositionStart={() => setComposing(true)}
                        onCompositionEnd={(e) => {
                          setComposing(false)
                          edit(name, e.currentTarget.value)
                        }}
                        onBlur={() => commit(name)}
                      />
                    </>
                  )}
                </div>
              ) : null
            })}
          </div>
        </section>
      ))}
    </div>
  )
}
