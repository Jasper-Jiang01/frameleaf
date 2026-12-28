import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import type { BridgePickedElement } from '../../web/bridgeClient'
import { tokensForProperty, type DesignTokens } from '../../web/designTokens'
import { groups, propertyLabel } from '../../web/inspectorGroups'
import type { Property } from '../../web/styleSource'
import { useI18n } from '../../i18n'

const styleKeyMap: Record<Property, string> = {
  width: 'width',
  height: 'height',
  'border-radius': 'borderRadius',
  opacity: 'opacity',
  'background-color': 'backgroundColor',
  color: 'color',
  display: 'display',
  position: 'position',
  left: 'left',
  top: 'top',
  'flex-direction': 'flexDirection',
  'justify-content': 'justifyContent',
  'align-items': 'alignItems',
  gap: 'gap',
  padding: 'padding',
  margin: 'margin',
  'grid-template-columns': 'gridTemplateColumns',
  'font-size': 'fontSize',
  'font-weight': 'fontWeight',
  'line-height': 'lineHeight',
  'letter-spacing': 'letterSpacing',
  'text-align': 'textAlign',
  border: 'border',
  'box-shadow': 'boxShadow'
}

const colorProps = new Set<Property>(['background-color', 'color'])
const skipProps = new Set<Property>(['top', 'left'])

function toHexColor(raw: string): string {
  const m = raw.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/)
  if (!m) return '#000000'
  if (m[4] !== undefined && Number(m[4]) === 0) return '#000000'
  return (
    '#' +
    m
      .slice(1, 4)
      .map((s) => Number(s).toString(16).padStart(2, '0'))
      .join('')
  )
}

function BridgeColorPicker({
  label,
  value,
  onFocus,
  onPreview,
  onCommit
}: {
  label: string
  value: string
  onFocus: () => void
  onPreview: (val: string) => void
  onCommit: (val: string) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const commitRef = useRef(onCommit)
  commitRef.current = onCommit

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
      className="bridgeColorSwatch"
      aria-label={label}
      value={value}
      onFocus={onFocus}
      onChange={(e) => onPreview(e.target.value)}
    />
  )
}

// Uncontrolled fields retain the native cursor while the live preview changes.
function BridgeInput({
  onCommit,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & {
  onCommit: (value: string) => void
}) {
  const timer = useRef<number | undefined>(undefined)
  const commit = useRef(onCommit)
  commit.current = onCommit
  const last = useRef(String(props.defaultValue ?? ''))
  const composing = useRef(false)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  function apply(input: HTMLInputElement) {
    window.clearTimeout(timer.current)
    if (input.value === last.current || composing.current) return
    last.current = input.value
    commit.current(input.value)
  }
  function schedule(input: HTMLInputElement) {
    window.clearTimeout(timer.current)
    if (!composing.current) timer.current = window.setTimeout(() => apply(input), 550)
  }
  return (
    <input
      {...props}
      onChange={(e) => schedule(e.currentTarget)}
      onCompositionStart={() => {
        composing.current = true
      }}
      onCompositionEnd={(e) => {
        composing.current = false
        schedule(e.currentTarget)
      }}
      onBlur={(e) => apply(e.currentTarget)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Enter') apply(e.currentTarget)
        if (e.key === 'Escape') {
          window.clearTimeout(timer.current)
          e.currentTarget.value = last.current
        }
      }}
    />
  )
}

export function BridgeInspector({
  impact,
  picked,
  matchedFile,
  designTokens,
  changed,
  onLocateFile,
  onEditText,
  onEditStyle,
  onPreviewStyle,
  onApplyToken,
  onOpenChanges,
  onQuickCopyAi
}: {
  impact: string[]
  picked: BridgePickedElement
  matchedFile: string
  designTokens: DesignTokens
  changed: number
  onLocateFile: (path: string) => void
  onEditText: (nextText: string) => void
  onEditStyle: (prop: Property, rawValue: string) => void
  onPreviewStyle: (prop: Property, value: string) => void
  onApplyToken: (prop: Property, ref: string) => void
  onOpenChanges: () => void
  onQuickCopyAi?: () => void
}) {
  const { locale, t } = useI18n()
  const [focusProp, setFocusProp] = useState<Property>('border-radius')
  const display = picked.styles.display ?? ''
  const matchedTokens = tokensForProperty(designTokens, focusProp)

  function isVisible(prop: Property) {
    if (skipProps.has(prop)) return false
    if (prop === 'grid-template-columns') return display.includes('grid')
    if (prop === 'flex-direction') return display.includes('flex')
    if (prop === 'align-items' || prop === 'justify-content') return /flex|grid/.test(display)
    return true
  }

  return (
    <div className="propertyScroll bridgeInspector">
      <div className="bridgeHead">
        <strong>
          {picked.component ? `${picked.component} · ` : ''}
          &lt;{picked.tag}&gt;
        </strong>
        {picked.className && (
          <p className="bridgeClasses">
            .{picked.className.split(/\s+/).filter(Boolean).join('.')}
          </p>
        )}
        <p className="bridgeMeta">
          {Math.round(picked.bounds.width)} × {Math.round(picked.bounds.height)} px
        </p>
      </div>

      {impact.map((message) => (
        <p className="bridgeHint" role="status" key={message}>
          {message}
        </p>
      ))}
      {matchedFile && (
        <button className="outline bridgeLocate" onClick={() => onLocateFile(matchedFile)}>
          {t('定位源码：', 'Locate source: ')}
          {matchedFile}
          {picked.sourceLine ? `:${picked.sourceLine}` : ''}
        </button>
      )}
      {onQuickCopyAi && (
        <button className="outline bridgeLocate" onClick={onQuickCopyAi}>
          <Copy />
          {t('一键复制给 Cursor / Claude Code', 'Copy Context for Cursor / Claude Code')}
        </button>
      )}

      {picked.text && (
        <label className="bridgeField">
          <span>{t('文本内容', 'Text content')}</span>
          <BridgeInput
            key={'bridge-text:' + picked.text}
            aria-label={t('文本内容', 'Text content')}
            defaultValue={picked.text}
            onCommit={(v) => onEditText(v)}
          />
        </label>
      )}

      {Object.values(designTokens ?? {}).some((group) => group.length > 0) && (
        <div className="tokenTray" aria-label={t('设计系统 Token', 'Design system tokens')}>
          <small>
            {t('项目 Token', 'Tokens')} · {propertyLabel(focusProp, locale)}
          </small>
          <div className="tokenPills">
            {matchedTokens.length === 0 && (
              <small>{t('此属性没有匹配的 Token', 'No matching tokens')}</small>
            )}
            {matchedTokens.map((tok) => (
              <button
                key={tok.name}
                type="button"
                className="tokenPill"
                title={`${tok.ref} (${tok.value})`}
                onClick={() => onApplyToken(focusProp, tok.ref)}
              >
                {tok.isColor && <i style={{ background: tok.value }} />}
                <span>{tok.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {groups.map((group) => {
        const items = group.items.filter(([prop]) => isVisible(prop))
        if (!items.length) return null
        return (
          <section key={group.title} className="bridgeGroup">
            <h4>{locale === 'en' ? group.enTitle : group.title}</h4>
            <div className="bridgeGrid">
              {items.map(([prop, , options]) => {
                const label = propertyLabel(prop, locale)
                const rawVal = picked.styles[styleKeyMap[prop]] ?? ''
                if (options) {
                  const hasOption = options.includes(rawVal)
                  return (
                    <label key={prop} className="bridgeField">
                      <span>{label}</span>
                      <select
                        key={prop + ':' + rawVal}
                        aria-label={label}
                        defaultValue={hasOption ? rawVal : ''}
                        onFocus={() => setFocusProp(prop)}
                        onChange={(e) => onEditStyle(prop, e.target.value)}
                      >
                        {!hasOption && <option value="">{rawVal || '—'}</option>}
                        {options.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </label>
                  )
                }
                if (colorProps.has(prop)) {
                  const hex = toHexColor(rawVal)
                  return (
                    <div key={prop} className="bridgeField bridgeWide">
                      <label htmlFor={`bridge-${prop}`}>{label}</label>
                      <div className="bridgeColorRow">
                        <BridgeColorPicker
                          label={t(`${label} 取色器`, `${label} color picker`)}
                          value={hex}
                          onFocus={() => setFocusProp(prop)}
                          onPreview={(v) => onPreviewStyle(prop, v)}
                          onCommit={(v) => onEditStyle(prop, v)}
                        />
                        <BridgeInput
                          id={`bridge-${prop}`}
                          key={prop + ':' + rawVal}
                          aria-label={label}
                          defaultValue={rawVal}
                          onFocus={() => setFocusProp(prop)}
                          onCommit={(v) => onEditStyle(prop, v.trim())}
                        />
                      </div>
                    </div>
                  )
                }
                return (
                  <label key={prop} className="bridgeField">
                    <span>{label}</span>
                    <BridgeInput
                      key={prop + ':' + rawVal}
                      aria-label={label}
                      defaultValue={rawVal}
                      onFocus={() => setFocusProp(prop)}
                      onCommit={(v) => onEditStyle(prop, v.trim())}
                    />
                  </label>
                )
              })}
            </div>
          </section>
        )
      })}

      {changed > 0 && (
        <button className="primary" onClick={onOpenChanges}>
          <Check />
          {t(`查看并应用到本地源码（${changed}）`, `Review & apply to disk (${changed})`)}
        </button>
      )}
      <p className="bridgeHint">
        {t(
          '停顿约 550 毫秒或按回车即可同步草稿。点「查看修改」确认后写回本地源码并触发 HMR。',
          'Pause for 550 ms or press Enter to stage edits. Review and apply to write to disk with HMR.'
        )}
      </p>
    </div>
  )
}
