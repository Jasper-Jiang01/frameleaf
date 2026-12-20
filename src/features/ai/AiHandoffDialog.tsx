import { useEffect, useRef } from 'react'
import { Copy, Plus, Sparkles } from 'lucide-react'
import type { CheckItem } from '../../web/aiHandoff'

export function AiHandoffDialog({
  open,
  targetLabel,
  trailText,
  viewport,
  aiGoal,
  checks,
  newCheckText,
  aiPrompt,
  onClose,
  onGoalChange,
  onToggleCheck,
  onNewCheckTextChange,
  onAddCheck,
  onCopyPrompt
}: {
  open: boolean
  targetLabel: string
  trailText: string
  viewport: string
  aiGoal: string
  checks: CheckItem[]
  newCheckText: string
  aiPrompt: string
  onClose: () => void
  onGoalChange: (value: string) => void
  onToggleCheck: (id: string) => void
  onNewCheckTextChange: (value: string) => void
  onAddCheck: () => void
  onCopyPrompt: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dlg = dialogRef.current
    if (!dlg) return
    if (open && !dlg.open) dlg.showModal()
    else if (!open && dlg.open) dlg.close()
  }, [open])

  if (!open) return null

  return (
    <dialog
      ref={dialogRef}
      aria-label="AI 协同与验收"
      className="changeDialog aiDialog"
      onClose={onClose}
    >
      <div className="changes">
        <div className="changeTitle">
          <strong>
            <Sparkles /> AI 协同与状态验收
          </strong>
          <button className="outline" onClick={() => dialogRef.current?.close()}>
            关闭
          </button>
        </div>
        <p className="aiMeta">
          目标：<b>{targetLabel}</b>
          {trailText && <span> · {trailText}</span>} · 视口 {viewport}
        </p>
        <label className="aiField">
          <span>要交给 Codex / 编程助手的新需求或交互逻辑</span>
          <textarea
            aria-label="新需求描述"
            rows={3}
            value={aiGoal}
            onChange={(e) => onGoalChange(e.target.value)}
            placeholder="例如：尚未收藏任何路线时，在 Saved 页显示返回探索页的按钮，收藏后隐藏。"
          />
        </label>
        <div className="aiChecklist">
          <strong>
            多状态验收清单（{checks.filter((c) => c.done).length} / {checks.length}）
          </strong>
          {checks.map((item) => (
            <label key={item.id} className="stepCheck">
              <input
                type="checkbox"
                checked={item.done}
                onChange={() => onToggleCheck(item.id)}
              />
              <span>{item.label}</span>
            </label>
          ))}
          <div className="addCheckRow">
            <input
              type="text"
              aria-label="添加验收项"
              value={newCheckText}
              onChange={(e) => onNewCheckTextChange(e.target.value)}
              placeholder="补充验收场景，如：取消收藏后入口恢复"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  onAddCheck()
                }
              }}
            />
            <button className="outline" type="button" onClick={onAddCheck}>
              <Plus />
              添加
            </button>
          </div>
        </div>
        <div className="aiPreview">
          <strong>生成的结构化上下文预览</strong>
          <pre className="promptBox" aria-label="AI 上下文预览">
            {aiPrompt}
          </pre>
        </div>
        <footer>
          <span>复制后交给 Codex 补齐逻辑，改完回到 Frameleaf 做视觉精修与验收。</span>
          <button className="primary" onClick={onCopyPrompt}>
            <Copy />
            复制给 Codex / AI
          </button>
        </footer>
      </div>
    </dialog>
  )
}
