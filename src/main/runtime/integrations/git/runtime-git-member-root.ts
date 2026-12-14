import fs from 'node:fs/promises'
import path from 'node:path'
import { normalizeRuntimePathForIdentity } from '../../../../shared/file-access/runtime-path-identity'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { parseWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import type { Worktree } from '../../../../shared/worktree/types'
import { findGitMemberAtRoot } from '../../workspaces/task-folder/companion-git-member'
import { assertRealGitCheckout } from '../../workspaces/task-folder/task-folder-checkout-authorization'
import type { RuntimeGitCommandHost, RuntimeGitTarget } from './runtime-git-command-target'

type MemberRootHost = Pick<RuntimeGitCommandHost, 'resolveTaskFolderTarget' | 'getAuthorizedRoots'>
type MemberRootTarget = Pick<RuntimeGitTarget, 'executionHostId'> & {
  worktree: Pick<Worktree, 'id' | 'path' | 'taskFolderRoot' | 'taskFolderMembers'>
}

/**
 * Real-path containment for authorization: exact on POSIX (no Unicode folding, so distinct names
 * never merge); on Windows case-insensitive except WSL's case-sensitive Linux tails.
 */
export function isRealPathInsideOrEqual(realRoot: string, realCandidate: string): boolean {
  const windows = process.platform === 'win32'
  const key = (value: string) =>
    windows ? normalizeRuntimePathForIdentity(path.resolve(value)) : path.resolve(value)
  const sep = windows ? '/' : path.sep
  const root = key(realRoot)
  const candidate = key(realCandidate)
  return candidate === root || candidate.startsWith(root.endsWith(sep) ? root : root + sep)
}

async function assertRealPathInside(root: string, candidate: string, message: string) {
  const [realRoot, realCandidate] = await Promise.all([fs.realpath(root), fs.realpath(candidate)])
  if (!isRealPathInsideOrEqual(realRoot, realCandidate)) {
    throw new Error(message)
  }
}

/** The checkout path of a Git member this host recorded or its project configures for the workspace. */
export async function authorizeRuntimeTaskFolderGitMember(
  host: MemberRootHost,
  target: MemberRootTarget,
  memberRoot: string
): Promise<string> {
  // An SSH twin's members live on another machine; resolving them here would read this disk.
  if (target.executionHostId !== LOCAL_EXECUTION_HOST_ID) {
    throw new Error('Access denied: member repositories are not available for this workspace host')
  }
  const { worktree } = target
  const members = worktree.taskFolderRoot
    ? worktree.taskFolderMembers
    : host.resolveTaskFolderTarget?.(worktree.id)?.members
  const member = findGitMemberAtRoot(members, memberRoot)
  if (!member) {
    throw new Error('Access denied: not a Git member of this workspace')
  }
  // No roots means nothing is authorized: a host must say where its checkouts may live.
  await assertRealGitCheckout(member.checkoutPath, (await host.getAuthorizedRoots?.()) ?? [])
  if (worktree.taskFolderRoot) {
    await assertRealPathInside(
      worktree.taskFolderRoot,
      member.checkoutPath,
      'Access denied: member checkout leaves the Task Folder'
    )
  }
  return member.checkoutPath
}

/** A `.git` pointer file must not lead Git to a repository outside the folder workspace. */
async function assertGitDirInside(root: string, checkout: string, message: string) {
  const marker = path.join(checkout, '.git')
  if (!(await fs.lstat(marker)).isFile()) {
    return
  }
  const gitDir = /^gitdir:\s*(.+)$/m.exec(await fs.readFile(marker, 'utf8'))?.[1]?.trim()
  if (!gitDir) {
    throw new Error(message)
  }
  await assertRealPathInside(root, path.resolve(checkout, gitDir), message).catch(() => {
    throw new Error(message)
  })
}

/** A Task Folder member, or a repository nested in a folder workspace's own folder; anything else is refused. */
export async function authorizeRuntimeGitMemberRoot(
  host: MemberRootHost,
  target: MemberRootTarget,
  memberRoot: string
): Promise<string> {
  if (parseWorkspaceKey(target.worktree.id)?.type !== 'folder') {
    return authorizeRuntimeTaskFolderGitMember(host, target, memberRoot)
  }
  if (target.executionHostId !== LOCAL_EXECUTION_HOST_ID) {
    throw new Error('Access denied: member repositories are not available for this workspace host')
  }
  const candidate = path.resolve(memberRoot)
  await assertRealGitCheckout(candidate, (await host.getAuthorizedRoots?.()) ?? [])
  await assertRealPathInside(
    target.worktree.path,
    candidate,
    'Access denied: repository is outside this folder workspace'
  )
  await assertGitDirInside(
    target.worktree.path,
    candidate,
    'Access denied: repository Git directory is outside this folder workspace'
  )
  return candidate
}
