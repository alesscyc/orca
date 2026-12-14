import type { EffectiveTaskFolderTarget } from '../../../../../../shared/project/task-folder/effective-task-folder-target'
import type { SourceControlPanelModel } from './use-panel-model'

export type SourceControlPanelReadyProps = {
  activeRepo: NonNullable<SourceControlPanelModel['activeRepo']>
  activeWorktree: NonNullable<SourceControlPanelModel['activeWorktree']>
  currentWorktreeId: string
  model: SourceControlPanelModel
  worktreePath: string
  /** The workspace's multi-repo target, or null for single-repo Source Control. */
  multiRepoTarget: EffectiveTaskFolderTarget | null
}
