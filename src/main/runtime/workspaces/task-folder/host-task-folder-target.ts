import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../../shared/execution-host/execution-host'
import {
  findRepoHostProject,
  resolveEffectiveTaskFolderTarget,
  type EffectiveTaskFolderTarget
} from '../../../../shared/project/task-folder/effective-task-folder-target'
import { getRepoMainWorktreeId, splitWorktreeId } from '../../../../shared/worktree/id'
import type { Store } from '../../../persistence/loading-store/store'
import { readWorktreeMetaForHost } from '../../../persistence/host-qualified-worktree-meta'

// Desktop Store or a host runtime's store; project reads are optional on partial stores.
export type HostTaskFolderStore = Parameters<typeof readWorktreeMetaForHost>[0] & {
  getRepos?: Store['getRepos']
  getProjects?: Store['getProjects']
  getProjectHostSetups?: Store['getProjectHostSetups']
}

/**
 * The multi-repo target of a workspace this host runs, read only from this host's own store: its
 * recorded Task Folder, else its project's configured members when it is the project's root workspace.
 * `recorded` is false for the latter: its root is a registered repo path, which may itself be a symlink.
 */
export function resolveHostTaskFolderTarget(
  store: HostTaskFolderStore,
  worktreeId: string
): (EffectiveTaskFolderTarget & { recorded: boolean }) | null {
  const meta = readWorktreeMetaForHost(store, worktreeId, LOCAL_EXECUTION_HOST_ID)
  if (meta?.taskFolderRoot) {
    return {
      taskFolderRoot: meta.taskFolderRoot,
      members: meta.taskFolderMembers ?? [],
      recorded: true
    }
  }
  const parsed = splitWorktreeId(worktreeId)
  const repos = store.getRepos?.() ?? []
  const repo = parsed
    ? repos.find(
        (candidate) =>
          candidate.id === parsed.repoId &&
          getRepoExecutionHostId(candidate) === LOCAL_EXECUTION_HOST_ID
      )
    : undefined
  // Only the project's exact root id qualifies; folder workspace instances carry a suffix.
  if (!repo || (worktreeId !== getRepoMainWorktreeId(repo) && parsed?.worktreePath !== repo.path)) {
    return null
  }
  const project = findRepoHostProject({
    repo,
    projects: store.getProjects?.() ?? [],
    projectHostSetups: store.getProjectHostSetups?.() ?? [],
    workspaceProjectId: meta?.projectId
  })
  // The root is this store's repo path, never the caller's spelling of it.
  const target = resolveEffectiveTaskFolderTarget({
    workspace: { path: repo.path, isMainWorktree: true },
    repo,
    project,
    repos
  })
  return target ? { ...target, recorded: false } : null
}
