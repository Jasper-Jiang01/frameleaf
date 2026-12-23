import { useEffect, useRef } from 'react'
import { Copy, Plus, Sparkles } from 'lucide-react'
import type { CheckItem } from '../../web/aiHandoff'
import { useI18n } from '../../i18n'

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
  const { t } = useI18n()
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
      aria-label={t('AI 协同与验收', 'AI Handoff & Verification')}
      className="changeDialog aiDialog"
      onClose={onClose}
    >
      <div className="changes">
        <div className="changeTitle">
          <strong>
            <Sparkles /> {t('AI 协同与状态验收', 'AI Handoff & State Checklist')}
          </strong>
          <button className="outline" onClick={() => dialogRef.current?.close()}>
            {t('关闭', 'Close')}
          </button>
        </div>
        <p className="aiMeta">
          {t('目标：', 'Target: ')}
          <b>{targetLabel}</b>
          {trailText && <span> · {trailText}</span>} · {t('视口', 'Viewport')} {viewport}
        </p>
        <label className="aiField">
          <span>
            {t(
              '要交给 Codex / 编程助手的新需求或交互逻辑',
              'Feature or interaction logic to hand off to Codex / coding agent'
            )}
          </span>
          <textarea
            aria-label={t('新需求描述', 'Feature description')}
            rows={3}
            value={aiGoal}
            onChange={(e) => onGoalChange(e.target.value)}
            placeholder={t(
              '例如：尚未收藏任何路线时，在 Saved 页显示返回探索页的按钮，收藏后隐藏。',
              'e.g. Show a "Back to Explore" button on Saved when empty, and hide it once a trail is saved.'
            )}
          />
        </label>
        <div className="aiChecklist">
          <strong>
            {t('多状态验收清单', 'Multi-state acceptance checklist')}（
            {checks.filter((c) => c.done).length} / {checks.length}）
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
              aria-label={t('添加验收项', 'Add checklist item')}
              value={newCheckText}
              onChange={(e) => onNewCheckTextChange(e.target.value)}
              placeholder={t(
                '补充验收场景，如：取消收藏后入口恢复',
                'Add a state check, e.g. button reappears after unsaving'
              )}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  onAddCheck()
                }
              }}
            />
            <button className="outline" type="button" onClick={onAddCheck}>
              <Plus />
              {t('添加', 'Add')}
            </button>
          </div>
        </div>
        <div className="aiPreview">
          <strong>{t('生成的结构化上下文预览', 'Generated structured context preview')}</strong>
          <pre className="promptBox" aria-label={t('AI 上下文预览', 'AI context preview')}>
            {aiPrompt}
          </pre>
        </div>
        <footer>
          <span>
            {t(
              '复制后交给 Codex 补齐逻辑，改完回到 Frameleaf 做视觉精修与验收。',
              'Copy to Codex / Claude Code to implement logic, then return to Frameleaf to polish & verify.'
            )}
          </span>
          <button className="primary" onClick={onCopyPrompt}>
            <Copy />
            {t('复制给 Codex / AI', 'Copy for Codex / AI')}
          </button>
        </footer>
      </div>
    </dialog>
  )
}
