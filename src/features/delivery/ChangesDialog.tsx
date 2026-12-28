import { useEffect, useRef } from 'react'
import { ArrowUpRight, Check, Copy, Download, FileDiff, RotateCcw, Sparkles } from 'lucide-react'
import type { Change } from 'diff'
import type { Edit } from '../../web/history'
import { localizeEditLabel } from '../../web/inspectorGroups'
import type { DeferredIntent } from '../../web/visualDraft'
import { useI18n } from '../../i18n'

export interface FileChangeItem {
  path: string
  parts?: Change[]
  steps: { edit: Edit; index: number }[]
}

export function ChangesDialog({
  open,
  summary,
  changed,
  canResetActive,
  impact,
  changes,
  conflicts,
  excludedEdits,
  onClose,
  onToggleSummary,
  onResetActive,
  onToggleEdit,
  onShowFile,
  onCopySummary,
  onExportPatch,
  onExportZip,
  canApplyLocal,
  hasLocalDir,
  onApplyLocal,
  deferred = [],
  onOpenAiHandoff
}: {
  open: boolean
  summary: boolean
  changed: number
  canResetActive: boolean
  impact: string[]
  changes: FileChangeItem[]
  conflicts: string[]
  excludedEdits: Set<number>
  onClose: () => void
  onToggleSummary: () => void
  onResetActive: () => void
  onToggleEdit: (index: number) => void
  onShowFile: (path: string) => void
  onCopySummary: () => void
  onExportPatch: () => void
  onExportZip: () => void
  canApplyLocal?: boolean
  hasLocalDir?: boolean
  onApplyLocal?: () => void
  deferred?: DeferredIntent[]
  onOpenAiHandoff?: () => void
}) {
  const { locale, t } = useI18n()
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
      aria-label={summary ? t('修改摘要', 'Edit Summary') : t('查看代码变更', 'Review Code Diff')}
      className="changeDialog"
      onClose={onClose}
    >
      <div className="changes">
        <div className="changeTitle">
          <strong>
            {summary ? t('按项交付摘要', 'Selective Delivery') : t('代码变更', 'Code Changes')} ·{' '}
            {t(`${changed} 个文件`, `${changed} ${changed === 1 ? 'file' : 'files'}`)}
          </strong>
          {changed > 0 && (
            <button onClick={onToggleSummary}>
              {summary ? t('查看源码差异', 'View Source Diff') : t('按项筛选', 'Select Edits')}
            </button>
          )}
          {!summary && canResetActive && (
            <button onClick={onResetActive}>
              <RotateCcw />
              {t('恢复当前文件', 'Reset Current File')}
            </button>
          )}
          <button className="outline" onClick={() => dialogRef.current?.close()}>
            {t('关闭', 'Close')}
          </button>
        </div>
        {!changed && !deferred.length && (
          <p>{t('与打开时的源码一致。', 'No changes since opening this project.')}</p>
        )}
        {deferred.length > 0 && (
          <section
            className="fileSummary"
            aria-label={t('设计意图说明', 'Deferred design intents')}
          >
            <strong>
              {t(
                `动态代码安全降级 · ${deferred.length} 项设计意图（已保护源码编译）`,
                `Compile-Safe Fallback · ${deferred.length} design intents`
              )}
            </strong>
            {deferred.map((d) => (
              <div key={d.id} className="stepCheck">
                <div>
                  <b>
                    {d.path} · L{d.line} · {d.target} · {d.label}
                  </b>
                  <span>
                    {d.before || t('默认', 'default')} → <em>{d.after}</em>（{d.reason}）
                  </span>
                </div>
              </div>
            ))}
            {onOpenAiHandoff && (
              <button className="outline" type="button" onClick={onOpenAiHandoff}>
                <Sparkles />
                {t('转交 AI 协同修改动态逻辑', 'Hand off dynamic logic to AI')}
              </button>
            )}
          </section>
        )}
        {summary && conflicts.length > 0 && (
          <div className="patchConflict" role="alert">
            {conflicts.join('；')}
          </div>
        )}
        {impact.map((message) => (
          <p className="bridgeHint" role="status" key={message}>
            {message}
          </p>
        ))}
        {changes.map((file) => (
          <div key={file.path}>
            {summary ? (
              <section className="fileSummary">
                <strong>{file.path}</strong>
                {!file.steps.length && (
                  <p>{t('已保存的草稿包含修改', 'Saved draft contains edits')}</p>
                )}
                {file.steps.map(({ edit, index }) => (
                  <label key={index} className="stepCheck">
                    <input
                      type="checkbox"
                      checked={!excludedEdits.has(index)}
                      onChange={() => onToggleEdit(index)}
                    />
                    <div>
                      {edit.note ? (
                        <>
                          <b>
                            {edit.note.target} · {localizeEditLabel(edit.note.label, locale)}
                          </b>
                          <span>
                            {edit.note.before || t('空', 'empty')} →{' '}
                            <em>{edit.note.after || t('空', 'empty')}</em>
                          </span>
                        </>
                      ) : (
                        <span>{t('手动编辑了文件', 'Edited file manually')}</span>
                      )}
                    </div>
                  </label>
                ))}
              </section>
            ) : (
              <>
                <button className="jump" onClick={() => onShowFile(file.path)}>
                  {file.path} <ArrowUpRight />
                </button>
                {file.parts ? (
                  <pre>
                    {file.parts.map((part, i) => (
                      <span
                        key={i}
                        className={part.added ? 'added' : part.removed ? 'removed' : undefined}
                      >
                        {part.value}
                      </span>
                    ))}
                  </pre>
                ) : (
                  <p>
                    {t(
                      '文件变化较大，请下载源码后查看。',
                      'File changed significantly. Export source to inspect.'
                    )}
                  </p>
                )}
              </>
            )}
          </div>
        ))}
        {changed > 0 && (
          <footer>
            <span>
              {hasLocalDir
                ? t(
                    '确认 Diff 后可直接按最小改动写回已打开的本地源码目录，或导出 .patch 补丁。',
                    'Write minimal diffs back to your local folder or export a git-apply .patch file.'
                  )
                : t(
                    '勾选要交付的修改项，可直接写回本地目录或导出标准 Unified Diff 补丁。',
                    'Check the edits to deliver, then export a standard Unified Diff .patch or ZIP.'
                  )}
            </span>
            <div className="deliverActions">
              <button className="outline" onClick={onCopySummary}>
                <Copy />
                {t('复制摘要', 'Copy Summary')}
              </button>
              <button className="outline" disabled={conflicts.length > 0} onClick={onExportPatch}>
                <FileDiff />
                {t('导出补丁 (.patch)', 'Export .patch')}
              </button>
              <button className="outline" onClick={onExportZip}>
                <Download />
                {t('导出 ZIP', 'Export ZIP')}
              </button>
              {canApplyLocal && onApplyLocal && (
                <button className="primary" disabled={conflicts.length > 0} onClick={onApplyLocal}>
                  <Check />
                  {t('应用到本地源码', 'Apply to Local Disk')}
                </button>
              )}
            </div>
          </footer>
        )}
      </div>
    </dialog>
  )
}
