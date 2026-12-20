import { useEffect, useRef } from 'react'
import { ArrowUpRight, Copy, Download, FileDiff, RotateCcw } from 'lucide-react'
import type { Change } from 'diff'
import type { Edit } from '../../web/history'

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
  onExportZip
}: {
  open: boolean
  summary: boolean
  changed: number
  canResetActive: boolean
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
      aria-label={summary ? '修改摘要' : '查看代码变更'}
      className="changeDialog"
      onClose={onClose}
    >
      <div className="changes">
        <div className="changeTitle">
          <strong>
            {summary ? '按项交付摘要' : '代码变更'} · {changed} 个文件
          </strong>
          {changed > 0 && (
            <button onClick={onToggleSummary}>
              {summary ? '查看源码差异' : '按项筛选'}
            </button>
          )}
          {!summary && canResetActive && (
            <button onClick={onResetActive}>
              <RotateCcw />
              恢复当前文件
            </button>
          )}
          <button className="outline" onClick={() => dialogRef.current?.close()}>
            关闭
          </button>
        </div>
        {!changed && <p>与打开时的源码一致。</p>}
        {summary && conflicts.length > 0 && (
          <div className="patchConflict" role="alert">
            {conflicts.join('；')}
          </div>
        )}
        {changes.map((file) => (
          <div key={file.path}>
            {summary ? (
              <section className="fileSummary">
                <strong>{file.path}</strong>
                {!file.steps.length && <p>已保存的草稿包含修改</p>}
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
                            {edit.note.target} · {edit.note.label}
                          </b>
                          <span>
                            {edit.note.before || '空'} → <em>{edit.note.after || '空'}</em>
                          </span>
                        </>
                      ) : (
                        <span>手动编辑了文件</span>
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
                  <p>文件变化较大，请下载源码后查看。</p>
                )}
              </>
            )}
          </div>
        ))}
        {changed > 0 && (
          <footer>
            <span>勾选要交付的修改项，导出标准 Unified Diff 补丁可直接 git apply。</span>
            <div className="deliverActions">
              <button className="outline" onClick={onCopySummary}>
                <Copy />
                复制摘要
              </button>
              <button className="outline" disabled={conflicts.length > 0} onClick={onExportPatch}>
                <FileDiff />
                导出补丁 (.patch)
              </button>
              <button className="primary" onClick={onExportZip}>
                <Download />
                导出 ZIP
              </button>
            </div>
          </footer>
        )}
      </div>
    </dialog>
  )
}
