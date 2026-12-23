import { useEffect, useRef } from 'react'
import { Check, RotateCcw } from 'lucide-react'
import type { ProjectSyncPlan } from '../../web/mergeProject'
import { useI18n } from '../../i18n'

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
  const { t } = useI18n()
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
      aria-label={t('同步新版工程', 'Sync Updated Project')}
      className="changeDialog syncDialog"
      onClose={onClose}
    >
      <div className="changes">
        <div className="changeTitle">
          <strong>
            <RotateCcw /> {t('同步新版工程（三方合并）', 'Sync Updated Project (3-Way Merge)')}
          </strong>
          <button className="outline" onClick={() => dialogRef.current?.close()}>
            {t('取消', 'Cancel')}
          </button>
        </div>
        <p className="aiMeta">
          {t(
            `新增 ${syncState.plan.addedCount} 个文件 · 更新 ${syncState.plan.updatedCount} 个 · 删除 ${syncState.plan.deletedCount} 个 · 自动保留非冲突修改 ${syncState.plan.autoMergedCount} 个 · `,
            `${syncState.plan.addedCount} added · ${syncState.plan.updatedCount} updated · ${syncState.plan.deletedCount} deleted · ${syncState.plan.autoMergedCount} auto-merged · `
          )}
          <b>
            {t(
              `${syncState.plan.conflicts.length} 处冲突`,
              `${syncState.plan.conflicts.length} conflicts`
            )}
          </b>
        </p>
        {deletedFiles.length > 0 && (
          <div className="syncDeleted" role="note">
            <strong>
              {t(
                '以下文件在新版中不存在，确认后将从当前工作区移除：',
                'The following files were removed in the incoming version and will be deleted on confirm:'
              )}
            </strong>
            <ul>
              {deletedFiles.map((f) => (
                <li key={f.path}>{f.path}</li>
              ))}
            </ul>
          </div>
        )}
        {!syncState.plan.conflicts.length && (
          <p className="syncClean">
            {t(
              '所有同事/AI 新增逻辑与你的视觉修改均无冲突，可直接安全合并到最新基线。',
              'All incoming logic updates and your visual edits merged cleanly with zero conflicts.'
            )}
          </p>
        )}
        {syncState.plan.conflicts.map((c) => (
          <div key={c.id} className="conflictCard">
            <div className="conflictHead">
              <b>
                {c.path} · {t(`第 ${c.line} 行`, `Line ${c.line}`)}
              </b>
              <div className="conflictToggle">
                <button
                  type="button"
                  aria-pressed={syncState.choices[c.id] === 'incoming'}
                  onClick={() => onChoose(c.id, 'incoming')}
                >
                  {t('保留新版', 'Keep Incoming')}
                </button>
                <button
                  type="button"
                  aria-pressed={syncState.choices[c.id] === 'draft'}
                  onClick={() => onChoose(c.id, 'draft')}
                >
                  {t('使用我的改动', 'Keep My Edit')}
                </button>
              </div>
            </div>
            <div className="conflictCompare">
              <div>
                <small>{t('新版（同事 / AI）', 'Incoming (Teammate / AI)')}</small>
                <pre>{c.incomingText || t('（已删除）', '(deleted)')}</pre>
              </div>
              <div>
                <small>{t('我的视觉草稿', 'My Visual Draft')}</small>
                <pre>{c.draftText || t('（已删除）', '(deleted)')}</pre>
              </div>
            </div>
          </div>
        ))}
        <footer>
          <span>
            {t(
              '合并后将以新版文件作为新基线，下一轮导出的补丁仅包含相对新版的改动。',
              'The incoming files become the new baseline so future patches only include diffs against it.'
            )}
          </span>
          <button className="primary" onClick={onConfirm}>
            <Check />
            {t('确认合并到最新基线', 'Confirm Merge')}
          </button>
        </footer>
      </div>
    </dialog>
  )
}
