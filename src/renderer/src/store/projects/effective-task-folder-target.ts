import { getRepoExecutionHostId } from '../../../../shared/execution-host/execution-host'
import {
  findRepoHostProject,
  resolveEffectiveTaskFolderTarget,
  type EffectiveTaskFolderTarget
} from '../../../../shared/project/task-folder/effective-task-folder-target'
import type { Worktree } from '../../../../shared/worktree/types'
import type { AppState } from '../types'
import { getIndexedReposById } from '../repos/repository-catalog-index'

type CatalogState = Partial<Pick<AppState, 'repos' | 'projects' | 'projectHostSetups'>>
type TaskFolderWorkspace = Pick<
  Worktree,
  | 'repoId'
  | 'path'
  | 'projectId'
  | 'hostId'
  | 'isMainWorktree'
  | 'taskFolderRoot'
  | 'taskFolderMembers'
>

/** The workspace's multi-repo Source Control target from the project catalog, or null for single-repo. */
export function effectiveTaskFolderTargetFromState(
  state: CatalogState,
  workspace: TaskFolderWorkspace | null | undefined
): EffectiveTaskFolderTarget | null {
  if (!workspace) {
    return null
  }
  const repos = state.repos ?? []
  // Same-id repos can exist on several hosts; only the workspace's own host row describes it.
  const rows = getIndexedReposById(repos, workspace.repoId)
  const repo = workspace.hostId
    ? rows.find((row) => getRepoExecutionHostId(row) === workspace.hostId)
    : rows.length === 1
      ? rows[0]
      : undefined
  const project = repo
    ? findRepoHostProject({
        repo,
        projects: state.projects ?? [],
        projectHostSetups: state.projectHostSetups ?? [],
        workspaceProjectId: workspace.projectId
      })
    : undefined
  return resolveEffectiveTaskFolderTarget({ workspace, repo, project, repos })
}
