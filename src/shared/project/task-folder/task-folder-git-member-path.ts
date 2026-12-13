import { relativePathInsideRoot } from '../../file-access/cross-platform-path'
import type { TaskFolderMemberCheckout } from './task-folder-types'

/** The Git member checkout holding `filePath`, and the path inside it; the deepest checkout wins. */
export function findTaskFolderGitMemberForPath(
  members: readonly TaskFolderMemberCheckout[] | undefined,
  filePath: string
): { checkoutPath: string; relativePath: string } | null {
  let match: { checkoutPath: string; relativePath: string } | null = null
  for (const member of members ?? []) {
    if (
      member.kind !== 'git' ||
      (match && match.checkoutPath.length >= member.checkoutPath.length)
    ) {
      continue
    }
    const relativePath = relativePathInsideRoot(member.checkoutPath, filePath)
    if (relativePath) {
      match = { checkoutPath: member.checkoutPath, relativePath }
    }
  }
  return match
}

export type TaskFolderTabGitPaths = {
  /** The Git member checkout to diff in, or null for the workspace's own checkout. */
  memberCheckoutPath: string | null
  relativePath: string
  oldPath?: string
}

/**
 * Where Git reads a Task Folder tab whose paths are relative to the Task Folder root: the deepest Git
 * member holding the file, else the workspace's own (anchor) checkout. Null outside a Task Folder.
 */
export function resolveTaskFolderTabGitPaths(
  workspace: {
    path: string
    taskFolderRoot?: string
    taskFolderMembers?: readonly TaskFolderMemberCheckout[]
  },
  tab: { filePath: string; relativePath: string; oldPath?: string }
): TaskFolderTabGitPaths | null {
  if (!workspace.taskFolderRoot) {
    return null
  }
  const member = findTaskFolderGitMemberForPath(workspace.taskFolderMembers, tab.filePath)
  const relativePath = member?.relativePath ?? relativePathInsideRoot(workspace.path, tab.filePath)
  if (!relativePath || !tab.relativePath.endsWith(relativePath)) {
    return null
  }
  // The tab's old path carries the same Task Folder prefix as its path.
  const prefix = tab.relativePath.slice(0, tab.relativePath.length - relativePath.length)
  const oldPath = tab.oldPath?.startsWith(prefix) ? tab.oldPath.slice(prefix.length) : undefined
  const isOwnWorkspaceCheckout =
    member !== null && relativePathInsideRoot(workspace.path, member.checkoutPath) === ''
  return {
    memberCheckoutPath: member && !isOwnWorkspaceCheckout ? member.checkoutPath : null,
    relativePath,
    ...(oldPath ? { oldPath } : {})
  }
}
