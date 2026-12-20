import {
  Frame,
  Type,
  Square,
  Copy,
  Trash2,
  Plus,
  Minus,
  Blend,
  Radius,
  Circle,
  Eye,
  EyeOff,
  Image as Picture,
  LockKeyhole,
  LockKeyholeOpen
} from 'lucide-react'
import type { SceneNode } from '@open-pencil/scene-graph'
import { solid, rgb } from '../../sample'
import { useDesignEditor, useDesignTick } from './EditorContext'

const fields = ['x', 'y', 'width', 'height', 'rotation', 'cornerRadius'] as const
const tags = ['X', 'Y', 'W', 'H', '°', 'R']

function hex(c: ReturnType<typeof rgb>) {
  return [c.r, c.g, c.b]
    .map((n) =>
      Math.min(255, Math.max(0, Math.round(n * 255)))
        .toString(16)
        .padStart(2, '0')
    )
    .join('')
    .toUpperCase()
}

export function Inspector() {
  const ed = useDesignEditor()
  useDesignTick()

  const selected = [...ed.state.selectedIds]
    .map((id) => ed.graph.getNode(id))
    .filter(Boolean) as SceneNode[]
  const node = selected.length === 1 ? selected[0] : undefined
  const fill = node?.fills[0]

  function change(p: Partial<SceneNode>) {
    if (node) ed.updateNodeWithUndo(node.id, p, '修改属性')
  }

  function color(value: string) {
    if (!node) return
    const next = solid(value)
    change({
      fills: fill
        ? [{ ...fill, color: { ...next.color, a: fill.color.a } }, ...node.fills.slice(1)]
        : [next]
    })
  }

  function number(
    key: (typeof fields)[number] | 'opacity' | 'fontSize' | 'fontWeight',
    el: HTMLInputElement
  ) {
    if (!node) return
    const min = ['width', 'height', 'fontSize', 'fontWeight'].includes(key)
      ? 1
      : ['opacity', 'cornerRadius'].includes(key)
        ? 0
        : -Infinity
    const max = key === 'opacity' ? 100 : key === 'fontWeight' ? 1000 : Infinity
    const factor = key === 'opacity' ? 100 : 1
    const value = el.valueAsNumber
    if (Number.isFinite(value)) change({ [key]: Math.min(max, Math.max(min, value)) / factor })
    el.value = String(Math.round(node[key] * factor * 100) / 100)
  }

  const NodeIcon = !node
    ? Square
    : node.type === 'TEXT'
      ? Type
      : node.type === 'FRAME'
        ? Frame
        : node.type === 'ELLIPSE'
          ? Circle
          : Square

  return (
    <div className="inspector" data-version={ed.state.sceneVersion}>
      {node ? (
        <>
          <section>
            <div className="row">
              <NodeIcon />
              <input
                key={node.id + ':' + node.name}
                className="name"
                aria-label="图层名"
                defaultValue={node.name}
                onBlur={(e) => change({ name: e.target.value.trim() || node.name })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                }}
              />
              <button title="锁定或解锁" onClick={() => change({ locked: !node.locked })}>
                {node.locked ? <LockKeyhole /> : <LockKeyholeOpen />}
              </button>
              <button title="切换可见性" onClick={() => change({ visible: !node.visible })}>
                {node.visible ? <Eye /> : <EyeOff />}
              </button>
            </div>
          </section>
          <fieldset disabled={node.locked}>
            <section>
              <h4>位置与尺寸</h4>
              <div className="grid">
                {fields.map((key, i) => (
                  <label key={key} className="field">
                    {key === 'cornerRadius' ? <Radius /> : <span>{tags[i]}</span>}
                    <input
                      key={node.id + ':' + key + ':' + Math.round(node[key] * 100)}
                      type="number"
                      aria-label={key}
                      defaultValue={Math.round(node[key] * 100) / 100}
                      onBlur={(e) => number(key, e.target)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                      }}
                    />
                  </label>
                ))}
              </div>
            </section>
            {node.type === 'TEXT' && (
              <section>
                <h4>文本</h4>
                <textarea
                  key={node.id + ':text:' + node.text}
                  aria-label="文本内容"
                  defaultValue={node.text}
                  onBlur={(e) => change({ text: e.target.value })}
                />
                <div className="grid">
                  <label className="field">
                    字号
                    <input
                      key={node.id + ':fs:' + node.fontSize}
                      type="number"
                      defaultValue={node.fontSize}
                      onBlur={(e) => number('fontSize', e.target)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                      }}
                    />
                  </label>
                  <label className="field">
                    字重
                    <input
                      key={node.id + ':fw:' + node.fontWeight}
                      type="number"
                      step={100}
                      defaultValue={node.fontWeight}
                      onBlur={(e) => number('fontWeight', e.target)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                      }}
                    />
                  </label>
                </div>
              </section>
            )}
            <section>
              <h4>外观</h4>
              <div className="row">
                <Blend />
                不透明度
                <label className="field percent">
                  <input
                    key={node.id + ':op:' + Math.round(node.opacity * 100)}
                    type="number"
                    aria-label="不透明度"
                    defaultValue={Math.round(node.opacity * 100)}
                    onBlur={(e) => number('opacity', e.target)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                    }}
                  />
                  %
                </label>
              </div>
            </section>
            <section>
              <h4>
                填充
                {!fill ? (
                  <button title="添加填充" onClick={() => color('D9D9DE')}>
                    <Plus />
                  </button>
                ) : (
                  <button
                    title="移除首个填充"
                    onClick={() => change({ fills: node.fills.slice(1) })}
                  >
                    <Minus />
                  </button>
                )}
              </h4>
              {fill && (
                <div className="row">
                  {fill.type === 'SOLID' ? (
                    <label className="field swatch">
                      <input
                        type="color"
                        aria-label="填充颜色"
                        value={'#' + hex(fill.color)}
                        onChange={(e) => color(e.target.value)}
                      />
                      {hex(fill.color)}
                    </label>
                  ) : (
                    <span>
                      <Picture /> {fill.type === 'IMAGE' ? '图片' : fill.type}
                    </span>
                  )}
                  <span className="muted">{Math.round(fill.opacity * 100)}%</span>
                </div>
              )}
            </section>
          </fieldset>
        </>
      ) : selected.length ? (
        <section>
          <h4>已选中 {selected.length} 个图层</h4>
        </section>
      ) : (
        <section>
          <h4>画布背景</h4>
          <label className="field swatch">
            <input
              type="color"
              aria-label="画布背景"
              value={'#' + hex(ed.state.pageColor)}
              onChange={(e) => ed.setPageColor(rgb(e.target.value))}
            />
            {hex(ed.state.pageColor)}
          </label>
          <p className="muted">选择图层以编辑其属性，或使用下方工具在画布上绘制。</p>
        </section>
      )}
      {selected.length > 0 && (
        <section className="actions">
          <button disabled={node?.locked} onClick={() => ed.duplicateSelected()}>
            <Copy />
            创建副本
          </button>
          <button disabled={node?.locked} onClick={() => ed.deleteSelected()}>
            <Trash2 />
            删除
          </button>
        </section>
      )}
    </div>
  )
}
