import { useEffect, useRef } from 'react'
import { Check, RotateCcw } from 'lucide-react'
import type { ProjectSyncPlan } from '../../web/mergeProject'

export type MergeChoice = 'incoming' | 'draft'

export interface SyncState {
  plan: ProjectSyncPlan
  choices: Record<string, MergeChoice>
}

export function SyncDialog({
  syncState,
  onClose,
  onChoose,
  onConfirm
}: {
  syncState?: SyncState
  onClose: () => void
  onChoose: (id: string, choice: MergeChoice) => void
  onConfirm: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dlg = dialogRef.current
    if (!dlg) return
    if (syncState && !dlg.open) dlg.showModal()
    else if (!syncState && dlg.open) dlg.close()
  }, [syncState])

  if (!syncState) return null
  const deletedFiles = syncState.plan.files.filter((f) => f.status === 'deleted')

  return (
    <dialog
      ref={dialogRef}
      aria-label="同步新版工程"
      className="changeDialog syncDialog"
      onClose={onClose}
    >
      <div className="changes">
        <div className="changeTitle">
          <strong>
            <RotateCcw /> 同步新版工程（三方合并）
          </strong>
          <button className="outline" onClick={() => dialogRef.current?.close()}>
            取消
          </button>
        </div>
        <p className="aiMeta">
          新增 {syncState.plan.addedCount} 个文件 · 更新 {syncState.plan.updatedCount} 个 · 删除{' '}
          {syncState.plan.deletedCount} 个 · 自动保留非冲突修改 {syncState.plan.autoMergedCount}{' '}
          个 · <b>{syncState.plan.conflicts.length} 处冲突</b>
        </p>
        {deletedFiles.length > 0 && (
          <div className="syncDeleted" role="note">
            <strong>以下文件在新版中不存在，确认后将从当前工作区移除：</strong>
            <ul>
              {deletedFiles.map((f) => (
                <li key={f.path}>{f.path}</li>
              ))}
            </ul>
          </div>
        )}
        {!syncState.plan.conflicts.length && (
          <p className="syncClean">
            所有同事/AI 新增逻辑与你的视觉修改均无冲突，可直接安全合并到最新基线。
          </p>
        )}
        {syncState.plan.conflicts.map((c) => (
          <div key={c.id} className="conflictCard">
            <div className="conflictHead">
              <b>
                {c.path} · 第 {c.line} 行
              </b>
              <div className="conflictToggle">
                <button
                  type="button"
                  aria-pressed={syncState.choices[c.id] === 'incoming'}
                  onClick={() => onChoose(c.id, 'incoming')}
                >
                  保留新版
                </button>
                <button
                  type="button"
                  aria-pressed={syncState.choices[c.id] === 'draft'}
                  onClick={() => onChoose(c.id, 'draft')}
                >
                  使用我的改动
                </button>
              </div>
            </div>
            <div className="conflictCompare">
              <div>
                <small>新版（同事 / AI）</small>
                <pre>{c.incomingText || '（已删除）'}</pre>
              </div>
              <div>
                <small>我的视觉草稿</small>
                <pre>{c.draftText || '（已删除）'}</pre>
              </div>
            </div>
          </div>
        ))}
        <footer>
          <span>合并后将以新版文件作为新基线，下一轮导出的补丁仅包含相对新版的改动。</span>
          <button className="primary" onClick={onConfirm}>
            <Check />
            确认合并到最新基线
          </button>
        </footer>
      </div>
    </dialog>
  )
}
