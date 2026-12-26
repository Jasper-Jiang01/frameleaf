import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent
} from 'react'
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CodeXml,
  Component,
  Crosshair,
  Image,
  MousePointer2,
  Search,
  Square,
  Type,
  X
} from 'lucide-react'
import type { LayerIndex, Row } from '../../web/layers'
import { filename } from '../../web/project'
import type { Layer } from '../../web/render'
import { useI18n } from '../../i18n'
import './LayerTree.css'

export interface LayerTreeHandle {
  reveal: (clear?: boolean) => void
  focusComponent: (row: Row) => void
  find: () => void
}

export const LayerTree = forwardRef<
  LayerTreeHandle,
  {
    index: LayerIndex
    selected: string
    selectedIds?: Set<string>
    owner?: string
    hovered?: string
    visual: boolean
    vueProject: boolean
    ready: boolean
    onPick: (row: Row, additive?: boolean) => void
    onHover: (layer?: Layer) => void
  }
>(function LayerTree(
  { index, selected, selectedIds, owner, hovered, visual, vueProject, ready, onPick, onHover },
  ref
) {
  const { t } = useI18n()
  const [componentMode, setComponentMode] = useState(false)
  const [query, setQuery] = useState('')
  const [folded, setFolded] = useState<Set<string>>(() => new Set())
  const [focusId, setFocusId] = useState('')
  const [scopeId, setScopeId] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const scope = useMemo(() => index.components.get(scopeId), [index.components, scopeId])

  const source = useMemo(() => {
    if (componentMode) return index.components
    const id = scope?.id
    if (!id) return index.elements
    const subset = new Map<string, Row>()
    for (const [key, row] of index.elements) {
      if (row.layer.owners?.some((o) => o.id === id)) subset.set(key, row)
    }
    return subset
  }, [componentMode, index.components, index.elements, scope])

  const baseDepth = scope?.layer.depth ?? 0

  useEffect(() => {
    if (scopeId && (!scope || !source.has(selected))) setScopeId('')
  }, [selected, scope, scopeId, source])

  const linked = useMemo(() => {
    if (!componentMode) return hovered
    return index.elements.get(hovered ?? '')?.layer.owners?.at(-1)?.id
  }, [componentMode, hovered, index.elements])

  const current = componentMode ? owner : selected
  const term = query.trim().toLowerCase()

  const matches = useMemo(() => {
    const hits = new Set<string>()
    const visible = new Set<string>()
    if (!term) return { hits, visible }
    for (const row of source.values()) {
      const l = row.layer
      const value = row.path || [row.title, l.tag, l.name, l.classes, l.caption, l.path].join(' ')
      if (value.toLowerCase().includes(term)) {
        hits.add(row.id)
        for (let r: Row | undefined = row; r && !visible.has(r.id); r = r.parent) visible.add(r.id)
      }
    }
    return { hits, visible }
  }, [source, term])

  const rows = useMemo(() => {
    const result: Row[] = []
    let cutoff = Infinity
    for (const row of source.values()) {
      if (term) {
        if (!matches.visible.has(row.id)) continue
      } else {
        if (row.depth > cutoff) continue
        cutoff = folded.has(row.id) ? row.depth : Infinity
      }
      result.push(row)
    }
    return result
  }, [source, term, matches, folded])

  const hasBranches = rows.some((r) => r.branch)
  const collapsed = rows.some((r) => r.branch && folded.has(r.id))
  const tabStop =
    rows.find((r) => r.id === focusId)?.id ?? rows.find((r) => r.id === current)?.id ?? rows[0]?.id

  const reveal = useCallback(
    (clear = false) => {
      const row = source.get(current ?? '')
      if (!row) return
      if (clear) setQuery('')
      setFolded((prev) => {
        let changed = false
        for (let r = row.parent; r; r = r.parent) {
          if (prev.has(r.id)) {
            changed = true
            break
          }
        }
        if (!changed) return prev
        const next = new Set(prev)
        for (let r = row.parent; r; r = r.parent) next.delete(r.id)
        return next
      })
      setFocusId(row.id)
      requestAnimationFrame(() => {
        listRef.current?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' })
      })
    },
    [source, current]
  )

  useEffect(() => {
    reveal()
  }, [current, reveal])

  useEffect(() => {
    setFolded((prev) => {
      let changed = false
      for (const id of prev) {
        if (!index.elements.has(id) && !index.components.has(id)) {
          changed = true
          break
        }
      }
      if (!changed) return prev
      const next = new Set<string>()
      for (const id of prev) {
        if (index.elements.has(id) || index.components.has(id)) next.add(id)
      }
      return next
    })
  }, [index])

  const focusComponent = useCallback((row: Row) => {
    if (!row.path) return
    setComponentMode(false)
    setQuery('')
    setScopeId(row.id)
  }, [])

  useImperativeHandle(
    ref,
    () => ({
      reveal,
      focusComponent,
      find: () => searchRef.current?.focus()
    }),
    [reveal, focusComponent]
  )

  function icon(row: Row) {
    if (row.path) return Component
    if (!visual) return CodeXml
    if (['img', 'svg'].includes(row.layer.tag)) return Image
    if (['button', 'a'].includes(row.layer.tag)) return MousePointer2
    return row.layer.caption ? Type : Square
  }

  function toggle(row: Row) {
    if (!row.branch || term) return
    setFolded((prev) => {
      const next = new Set(prev)
      if (next.has(row.id)) next.delete(row.id)
      else next.add(row.id)
      return next
    })
  }

  function toggleAll() {
    if (collapsed) setFolded(new Set())
    else {
      const next = new Set<string>()
      for (const row of source.values()) if (row.branch) next.add(row.id)
      setFolded(next)
    }
  }

  function pick(row: Row, additive = false) {
    setFocusId(row.id)
    onPick(row, componentMode ? false : additive)
  }

  function move(event: KeyboardEvent<HTMLDivElement>, row: Row, i: number) {
    const key = event.key
    let target: Row | undefined
    if (key === 'ArrowDown') target = rows[i + 1]
    else if (key === 'ArrowUp') target = rows[i - 1]
    else if (key === 'Home') target = rows[0]
    else if (key === 'End') target = rows.at(-1)
    else if (key === 'ArrowRight') {
      if (row.branch && folded.has(row.id) && !term) toggle(row)
      else if (rows[i + 1]?.parent === row) target = rows[i + 1]
    } else if (key === 'ArrowLeft') {
      if (row.branch && !folded.has(row.id) && !term) toggle(row)
      else if (row.parent && source.has(row.parent.id)) target = row.parent
    } else if (key === 'Enter' || key === ' ') pick(row)
    else return
    event.preventDefault()
    if (target) {
      setFocusId(target.id)
      listRef.current?.querySelector<HTMLElement>('[data-row="' + target.id + '"]')?.focus()
      onHover(target.layer)
    }
  }

  function firstHit() {
    const first = rows.find((r) => matches.hits.has(r.id))
    if (first) pick(first)
  }

  return (
    <>
      <div className="layerTools">
        <div className="treeHead">
          {vueProject ? (
            <>
              <button
                aria-pressed={!componentMode}
                onClick={() => {
                  setComponentMode(false)
                  setQuery('')
                }}
              >
                {t('页面图层', 'Layers')}
              </button>
              <button
                aria-pressed={componentMode}
                onClick={() => {
                  setComponentMode(true)
                  setScopeId('')
                  setQuery('')
                }}
              >
                <Component />
                {t('组件', 'Components')}
              </button>
            </>
          ) : (
            <strong>{t('页面图层', 'Layers')}</strong>
          )}
          <small>{term ? matches.hits.size : source.size}</small>
          <button
            title={t('定位选中图层', 'Reveal selected layer')}
            onClick={() => reveal(true)}
            disabled={!current}
          >
            <Crosshair />
          </button>
          <button
            title={collapsed ? t('展开全部', 'Expand all') : t('折叠全部', 'Collapse all')}
            onClick={toggleAll}
            disabled={!!term || !hasBranches}
          >
            {collapsed ? <ChevronsUpDown /> : <ChevronsDownUp />}
          </button>
        </div>
        {scope && (
          <button
            className="scopeChip"
            title={t('退出组件聚焦', 'Clear component focus')}
            onClick={() => {
              setScopeId('')
              setQuery('')
            }}
          >
            <Component />
            <span>
              {scope.title}
              {scope.number ? ' #' + scope.number : ''}
            </span>
            <X />
          </button>
        )}
        <label className="layerSearch">
          <Search />
          <input
            ref={searchRef}
            aria-label={
              componentMode ? t('搜索组件', 'Search components') : t('搜索图层', 'Search layers')
            }
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              componentMode
                ? t('组件名或文件路径', 'Component name or file path')
                : t('名称、文字或标签', 'Name, text, or tag')
            }
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                setQuery('')
              } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault()
                firstHit()
              }
            }}
          />
          {query && (
            <button title={t('清空搜索', 'Clear search')} onClick={() => setQuery('')}>
              <X />
            </button>
          )}
        </label>
      </div>
      <div
        className="outlineList"
        ref={listRef}
        role="tree"
        aria-label={
          componentMode ? t('组件层级', 'Component hierarchy') : t('页面图层', 'Page layers')
        }
        onPointerLeave={() => onHover()}
        onBlur={() => onHover()}
      >
        {!rows.length ? (
          <p>
            {!ready && vueProject
              ? t('预览后显示项目图层', 'Layers appear after preview starts')
              : term
                ? t('没有匹配项', 'No matches')
                : componentMode
                  ? t('没有可定位的组件', 'No inspectable components')
                  : t('暂无可编辑图层', 'No editable layers')}
          </p>
        ) : (
          <div key={componentMode ? 'components' : 'layers'} className="outlineInner">
            {rows.map((row, i) => {
              const Icon = icon(row)
              const isSelected = componentMode
                ? row.id === current
                : selectedIds
                  ? selectedIds.has(row.id)
                  : row.id === current
              const isLinked = row.id === linked
              const isAncestor = !!term && !matches.hits.has(row.id)
              return (
                <div
                  key={row.id}
                  className={
                    'treeRow' +
                    (isSelected ? ' selected' : '') +
                    (isLinked ? ' linked' : '') +
                    (isAncestor ? ' ancestor' : '')
                  }
                  role="treeitem"
                  aria-level={Math.max(1, row.depth - baseDepth + 1)}
                  aria-expanded={row.branch ? !!term || !folded.has(row.id) : undefined}
                  aria-selected={isSelected}
                  data-row={row.id}
                  tabIndex={tabStop === row.id ? 0 : -1}
                  style={{ paddingLeft: Math.max(0, Math.min(row.depth - baseDepth, 8)) * 13 + 3 }}
                  title={
                    row.path ||
                    [row.layer.name, row.layer.caption, row.layer.path].filter(Boolean).join(' · ')
                  }
                  onPointerEnter={() => onHover(row.layer)}
                  onClick={(e) => pick(row, e.shiftKey || e.metaKey || e.ctrlKey)}
                  onDoubleClick={() => focusComponent(row)}
                  onKeyDown={(e) => move(e, row, i)}
                >
                  {row.branch ? (
                    <button
                      tabIndex={-1}
                      className="disclose"
                      disabled={!!term}
                      title={
                        (folded.has(row.id) ? t('展开 ', 'Expand ') : t('折叠 ', 'Collapse ')) +
                        row.title
                      }
                      onMouseDown={(e) => e.preventDefault()}
                      onDoubleClick={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation()
                        toggle(row)
                      }}
                    >
                      {folded.has(row.id) && !term ? <ChevronRight /> : <ChevronDown />}
                    </button>
                  ) : (
                    <i />
                  )}
                  <Icon className={row.path ? 'diamond' : undefined} />
                  <span>{visual || row.path ? row.title : row.layer.name}</span>
                  {row.number ? (
                    <small>
                      {row.number} / {row.total}
                    </small>
                  ) : !row.path &&
                    visual &&
                    row.layer.caption &&
                    row.layer.name !== row.layer.tag ? (
                    <small>{row.layer.name}</small>
                  ) : !row.path && !visual && row.layer.path ? (
                    <small>{filename(row.layer.path)}</small>
                  ) : null}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </>
  )
})
