import { getRepoExecutionHostId } from '../../execution-host/execution-host'
import type { Repo } from '../../repository/repo-types'
import type { Project, ProjectHostSetup } from '../project-types'
import type { TaskFolderMemberCheckout } from './task-folder-types'

export type EffectiveTaskFolderTarget = {
  taskFolderRoot: string
  members: readonly TaskFolderMemberCheckout[]
}

type HostRepo = Pick<Repo, 'id' | 'path'> & Partial<Pick<Repo, 'connectionId' | 'executionHostId'>>

export type EffectiveTaskFolderInputs = {
  workspace: {
    path: string
    isMainWorktree?: boolean
    taskFolderRoot?: string
    taskFolderMembers?: readonly TaskFolderMemberCheckout[]
  }
  repo: (HostRepo & Partial<Pick<Repo, 'kind' | 'displayName'>>) | null | undefined
  project?: Pick<Project, 'members'> | null | undefined
  repos?: readonly HostRepo[]
}

/**
 * The project a repo is set up for on its own host; the workspace's stamped project is the fallback.
 * Renderer and host share this precedence so both derive the same member set.
 */
export function findRepoHostProject<TProject extends Pick<Project, 'id'>>(args: {
  repo: HostRepo
  projects: readonly TProject[]
  projectHostSetups: readonly Pick<ProjectHostSetup, 'repoId' | 'hostId' | 'projectId'>[]
  workspaceProjectId?: string
}): TProject | undefined {
  const hostId = getRepoExecutionHostId(args.repo)
  const setup = args.projectHostSetups.find(
    (entry) => entry.repoId === args.repo.id && (!entry.hostId || entry.hostId === hostId)
  )
  const projectId = setup?.projectId ?? args.workspaceProjectId
  return projectId ? args.projects.find((entry) => entry.id === projectId) : undefined
}

function qualifies(members: readonly TaskFolderMemberCheckout[], folderAnchor: boolean): boolean {
  return folderAnchor ? members.some((member) => member.kind === 'git') : members.length > 1
}

/**
 * The multi-repo target a workspace's Source Control spans: its materialized Task Folder only.
 * Project root workspaces follow upstream behavior (OriginalFolderOverview or single-repo view).
 */
export function resolveEffectiveTaskFolderTarget(
  inputs: EffectiveTaskFolderInputs
): EffectiveTaskFolderTarget | null {
  const { workspace, repo } = inputs
  const folderAnchor = repo?.kind === 'folder'
  if (workspace.taskFolderRoot) {
    const members = workspace.taskFolderMembers ?? []
    // An unknown repo cannot say which rule applies; any Git member is what the folder rule needs.
    return qualifies(members, folderAnchor || !repo)
      ? { taskFolderRoot: workspace.taskFolderRoot, members }
      : null
  }
  return null
}
