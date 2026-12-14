import { getRepoExecutionHostId } from '../../execution-host/execution-host'
import {
  normalizeRuntimePathForComparison,
  relativePathInsideRoot
} from '../../file-access/cross-platform-path'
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
    /** Only the project's own root workspace derives members; folder workspace instances share its path. */
    isMainWorktree?: boolean
    taskFolderRoot?: string
    taskFolderMembers?: readonly TaskFolderMemberCheckout[]
  }
  repo: (HostRepo & Partial<Pick<Repo, 'kind' | 'displayName'>>) | null | undefined
  /** The project the repo is set up for on its host; its members are what a new workspace materializes. */
  project: Pick<Project, 'members'> | null | undefined
  /** Registered repos, searched for a linked member's checkout on the workspace repo's host. */
  repos: readonly HostRepo[]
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
 * The multi-repo target a workspace's Source Control spans: its materialized Task Folder, else, for
 * a multi-repo project's root workspace, the project's configured members where they live on disk.
 * Null when the workspace is single-repo. Members that do not resolve on this host are skipped.
 */
export function resolveEffectiveTaskFolderTarget(
  inputs: EffectiveTaskFolderInputs
): EffectiveTaskFolderTarget | null {
  const { workspace, repo, project, repos } = inputs
  const folderAnchor = repo?.kind === 'folder'
  if (workspace.taskFolderRoot) {
    const members = workspace.taskFolderMembers ?? []
    // An unknown repo cannot say which rule applies; any Git member is what the folder rule needs.
    return qualifies(members, folderAnchor || !repo)
      ? { taskFolderRoot: workspace.taskFolderRoot, members }
      : null
  }
  if (
    !repo ||
    workspace.isMainWorktree !== true ||
    !project?.members?.length ||
    normalizeRuntimePathForComparison(workspace.path) !==
      normalizeRuntimePathForComparison(repo.path)
  ) {
    return null
  }

  const hostId = getRepoExecutionHostId(repo)
  const root = workspace.path
  const seen = new Set<string>()
  const members: TaskFolderMemberCheckout[] = []
  const add = (member: Omit<TaskFolderMemberCheckout, 'checkoutPath' | 'relativePath'>): void => {
    const key = normalizeRuntimePathForComparison(member.sourcePath)
    if (seen.has(key)) {
      return
    }
    seen.add(key)
    const isAnchor = key === normalizeRuntimePathForComparison(repo.path)
    members.push({
      ...member,
      checkoutPath: isAnchor ? root : member.sourcePath,
      relativePath: relativePathInsideRoot(root, member.sourcePath) ?? member.displayName
    })
  }

  for (const member of project.members) {
    const linkedRepo = member.repoId
      ? repos.find(
          (candidate) =>
            candidate.id === member.repoId && getRepoExecutionHostId(candidate) === hostId
        )
      : undefined
    // An unbound disk path names no host, so it cannot be trusted to live on this one.
    const sourcePath = member.repoId
      ? linkedRepo?.path
      : member.sourceHostId === hostId
        ? member.sourcePath
        : undefined
    if (!sourcePath) {
      continue
    }
    add({
      memberId: member.id,
      displayName: member.displayName,
      kind: member.kind,
      sourcePath,
      ...(member.repoId ? { repoId: member.repoId } : {})
    })
  }
  if (!seen.has(normalizeRuntimePathForComparison(repo.path))) {
    add({
      memberId: repo.id,
      displayName: repo.displayName ?? repo.id,
      kind: folderAnchor ? 'folder' : 'git',
      sourcePath: repo.path
    })
    members.unshift(members.pop()!)
  }
  return qualifies(members, folderAnchor) ? { taskFolderRoot: root, members } : null
}
