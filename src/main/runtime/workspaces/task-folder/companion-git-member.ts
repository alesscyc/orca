import path from 'node:path'
import type { TaskFolderMemberCheckout } from '../../../../shared/project/task-folder/task-folder-types'
import { normalizeRuntimePathForIdentity } from '../../../../shared/file-access/runtime-path-identity'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import { resolveHostTaskFolderTarget, type HostTaskFolderStore } from './host-task-folder-target'
import { assertRealGitCheckout, authorizedRoots } from './task-folder-checkout-authorization'

// Desktop Store or a host runtime's store: both answer metadata, the project catalog and allowed roots.
export type CompanionGitMemberStore = HostTaskFolderStore & RuntimeStore

/** A Git member checkout of this host's workspace (recorded or project-configured), matched by its root path. */
export function findCompanionGitMember(
  store: HostTaskFolderStore,
  worktreeId: string,
  memberRootPath: string
): TaskFolderMemberCheckout | undefined {
  return findGitMemberAtRoot(
    resolveHostTaskFolderTarget(store, worktreeId)?.members,
    memberRootPath
  )
}

/** The workspace's Git member at this root, refused unless it is still a real, authorized checkout. */
export async function requireAuthorizedCompanionGitMember(
  target: { store: CompanionGitMemberStore; worktreeId: string; memberRootPath: string },
  notFoundMessage: string
): Promise<TaskFolderMemberCheckout> {
  const { store, worktreeId, memberRootPath } = target
  const member = findCompanionGitMember(store, worktreeId, memberRootPath)
  if (!member) {
    throw new Error(notFoundMessage)
  }
  await assertRealGitCheckout(member.checkoutPath, await authorizedRoots(store))
  return member
}

export function findGitMemberAtRoot(
  members: readonly TaskFolderMemberCheckout[] | undefined,
  memberRootPath: string
): TaskFolderMemberCheckout | undefined {
  // Windows paths (not WSL tails) are case-insensitive; POSIX names compare exactly.
  const key = (value: string) => {
    const resolved = path.resolve(value)
    return process.platform === 'win32' ? normalizeRuntimePathForIdentity(resolved) : resolved
  }
  const targetPath = key(memberRootPath)
  return members?.find((entry) => entry.kind === 'git' && key(entry.checkoutPath) === targetPath)
}
