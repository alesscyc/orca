import fs from 'node:fs/promises'
import path from 'node:path'
import type { MultiRepoWorkspaceStatusSnapshot } from '../../../../shared/project/source-control/multi-repo-source-control-types'
import type { TaskFolderMemberCheckout } from '../../../../shared/project/task-folder/task-folder-types'
import { resolveHostTaskFolderTarget } from '../task-folder/host-task-folder-target'
import {
  authorizedRoots,
  canonicalRootsFor,
  hasOwnGitMarker
} from '../task-folder/task-folder-checkout-authorization'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import { isCanonicalPathContained } from '../task-folder/task-folder-symlink'
import { collectMultiRepoWorkspaceStatus } from './multi-repo-status-aggregator'

export type MultiRepoStatusRequest = {
  worktreeId?: string
  workspaceRoot: string
  explicitMembers?: TaskFolderMemberCheckout[]
  discoverNested?: boolean
  maxDepth?: number
  ignoreRelativePaths?: string[]
}

type AuthorizeOptions = { allowMissing?: boolean; allowSymlinkLeaf?: boolean }

/** Status of a Task Folder or plain folder, read only inside this host's authorized roots. */
export async function collectAuthorizedMultiRepoStatus(
  store: RuntimeStore,
  args: MultiRepoStatusRequest
): Promise<MultiRepoWorkspaceStatusSnapshot> {
  const target = args.worktreeId ? resolveHostTaskFolderTarget(store, args.worktreeId) : null
  if (args.worktreeId && !target) {
    throw new Error('Workspace metadata not found on local host')
  }
  const workspaceRoot = target ? target.taskFolderRoot : args.workspaceRoot
  const members = target ? target.members : args.explicitMembers
  const canonicalRoots = await canonicalRootsFor(await authorizedRoots(store), [
    workspaceRoot,
    ...(members ?? []).map((member) => member.checkoutPath)
  ])

  const authorizeAsync = async (
    candidate: string,
    options?: AuthorizeOptions
  ): Promise<string | null> => {
    const stat = await fs.lstat(candidate).catch(() => null)
    if (!stat) {
      if (options?.allowMissing) {
        return null
      }
      throw new Error('Access denied: path does not exist')
    }
    if (!options?.allowSymlinkLeaf && (stat.isSymbolicLink() || !stat.isDirectory())) {
      throw new Error('Access denied: path is not a real directory')
    }
    const real = await fs.realpath(candidate).catch(() => null)
    if (!real) {
      throw new Error('Access denied: path could not be resolved')
    }
    if (options?.allowSymlinkLeaf) {
      const targetStat = await fs.stat(real).catch(() => null)
      if (!targetStat || !targetStat.isDirectory()) {
        throw new Error('Access denied: path is not a directory')
      }
    }
    const allowed = canonicalRoots.some((root) => isCanonicalPathContained(real, root))
    if (!allowed) {
      throw new Error('Access denied: path is outside authorized workspace roots')
    }
    return real
  }

  const authorizeMembers = async (
    members: readonly TaskFolderMemberCheckout[] | undefined
  ): Promise<TaskFolderMemberCheckout[] | undefined> => {
    if (!members) {
      return undefined
    }
    const results = await Promise.all(
      members
        .filter((member) => member.kind === 'git')
        .map(async (member) => {
          const authorized = await authorizeAsync(member.checkoutPath, { allowMissing: true })
          // A symlinked or missing .git would run Git in another repository; skip the member instead.
          if (!authorized || !(await hasOwnGitMarker(member.checkoutPath))) {
            return null
          }
          // Preserve the caller's checkoutPath spelling so symlinked ancestors (e.g. /var -> /private/var)
          // still match WorktreeMeta.taskFolderMembers and anchorCheckoutPath in Source Control actions.
          return member
        })
    )
    return results.filter((entry): entry is TaskFolderMemberCheckout => entry !== null)
  }

  const discoveryOptions = {
    authorizedRoots: canonicalRoots,
    ...(args.maxDepth !== undefined ? { maxDepth: args.maxDepth } : {}),
    ...(args.ignoreRelativePaths ? { ignoreRelativePaths: args.ignoreRelativePaths } : {})
  }

  if (target) {
    await authorizeAsync(target.taskFolderRoot, { allowSymlinkLeaf: !target.recorded })
    const authorizedMembers = await authorizeMembers(target.members)
    return collectMultiRepoWorkspaceStatus({
      workspaceRoot: target.taskFolderRoot,
      explicitMembers: authorizedMembers,
      discoverNested: args.discoverNested,
      discoveryOptions
    })
  }
  // Plain folder workspaces may be registered via a symlink path; authorize its canonical target.
  await authorizeAsync(args.workspaceRoot, { allowSymlinkLeaf: true })
  const authorizedMembers = await authorizeMembers(args.explicitMembers)
  return collectMultiRepoWorkspaceStatus({
    workspaceRoot: path.resolve(args.workspaceRoot),
    explicitMembers: authorizedMembers,
    discoverNested: args.discoverNested,
    discoveryOptions
  })
}
