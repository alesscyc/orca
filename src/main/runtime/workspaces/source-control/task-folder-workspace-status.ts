import fs from 'node:fs/promises'
import path from 'node:path'
import type { MultiRepoWorkspaceStatusSnapshot } from '../../../../shared/project/source-control/multi-repo-source-control-types'
import type { TaskFolderMemberCheckout } from '../../../../shared/project/task-folder/task-folder-types'
import { resolveHostTaskFolderTarget } from '../task-folder/host-task-folder-target'
import { authorizedRoots, hasOwnGitMarker } from '../task-folder/task-folder-checkout-authorization'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import { isCanonicalPathContained } from '../task-folder/task-folder-symlink'
import {
  assertWslUncPathRunning,
  runAsWslUserAct,
  wslBlockedDistroError,
  wslDistrosForPath
} from '../../../wsl/filesystem/wsl-unc-access-gate'
import { refreshWslMappedDriveForUserAct } from '../../../wsl/filesystem/wsl-mapped-drive-share'
import { blockedWslDistroForPath } from '../../../wsl/filesystem/wsl-path-blocked-distro'
import { noteWslDistrosRunning } from '../../../wsl/discovery/wsl-background-distro-gate'
import { wslBridgeOfflineSubjectOfPath } from '../../../wsl/host-lifecycle/wsl-bridge-offline'
import { collectMultiRepoWorkspaceStatus } from './multi-repo-status-aggregator'

export type MultiRepoStatusRequest = {
  worktreeId?: string
  workspaceRoot: string
  explicitMembers?: TaskFolderMemberCheckout[]
  discoverNested?: boolean
  maxDepth?: number
  ignoreRelativePaths?: string[]
  /** The user's Refresh: it may start the stopped WSL distros the root and members live in (E9). */
  wakeWslDistro?: boolean
}

type AuthorizeOptions = { allowMissing?: boolean; allowSymlinkLeaf?: boolean }

/** Status of a Task Folder or plain folder, read only inside this host's authorized roots. */
export async function collectAuthorizedMultiRepoStatus(
  store: RuntimeStore,
  args: MultiRepoStatusRequest
): Promise<MultiRepoWorkspaceStatusSnapshot> {
  if (args.wakeWslDistro !== true) {
    return collectStatus(store, args)
  }
  const target = args.worktreeId ? resolveHostTaskFolderTarget(store, args.worktreeId) : null
  const root = target ? target.taskFolderRoot : args.workspaceRoot
  const members = (target ? target.members : args.explicitMembers) ?? []
  // An offline bridge project is never started, and its distro must not be either (E9).
  const paths = [root, ...members.map((member) => member.checkoutPath)].filter(
    (entry): entry is string => !!entry && !wslBridgeOfflineSubjectOfPath(entry)
  )
  await Promise.all(paths.map((entry) => refreshWslMappedDriveForUserAct(entry)))
  const snapshot = await runAsWslUserAct(
    paths.flatMap((entry) => wslDistrosForPath(entry)),
    () => collectStatus(store, args)
  )
  // The act's settle already ends the stopped holds; work deferred until these distros run is not drained by it.
  noteWslDistrosRunning(
    [root, ...snapshot.repositories.filter((r) => !r.error).map((r) => r.rootPath)].flatMap(
      (readPath) => (readPath ? wslDistrosForPath(readPath) : [])
    )
  )
  return snapshot
}

async function collectStatus(
  store: RuntimeStore,
  args: MultiRepoStatusRequest
): Promise<MultiRepoWorkspaceStatusSnapshot> {
  const target = args.worktreeId ? resolveHostTaskFolderTarget(store, args.worktreeId) : null
  if (args.worktreeId && !target) {
    throw new Error('Workspace metadata not found on local host')
  }
  const allowedRoots = await authorizedRoots(store)
  const canonicalRoots = (
    await Promise.all(
      allowedRoots.map(async (root) =>
        // A root in a stopped WSL distro stays as written: resolving it over 9P would start it (E9).
        (await blockedWslDistroForPath(root)) ? root : fs.realpath(root).catch(() => null)
      )
    )
  ).filter((root): root is string => root !== null)

  const authorizeAsync = async (
    candidate: string,
    options?: AuthorizeOptions
  ): Promise<string | null> => {
    // A status poll is no user act: a workspace root in a stopped WSL distro is refused untouched (E9).
    await assertWslUncPathRunning(candidate)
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

  // Members in a blocked WSL distro, by memberId; the collector reports these without touching them (E9).
  const refusedMembers = new Map<string, Error>()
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
          const blocked = await blockedWslDistroForPath(member.checkoutPath)
          if (blocked) {
            // Kept from its path alone; blocked only on Windows, so its path is a Windows one.
            const target = path.win32.resolve(member.checkoutPath)
            if (!canonicalRoots.some((root) => isCanonicalPathContained(target, root))) {
              return null
            }
            refusedMembers.set(member.memberId, wslBlockedDistroError(blocked))
            return member
          }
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
      discoveryOptions,
      refusedMembers
    })
  }
  // Plain folder workspaces may be registered via a symlink path; authorize its canonical target.
  await authorizeAsync(args.workspaceRoot, { allowSymlinkLeaf: true })
  const authorizedMembers = await authorizeMembers(args.explicitMembers)
  return collectMultiRepoWorkspaceStatus({
    workspaceRoot: path.resolve(args.workspaceRoot),
    explicitMembers: authorizedMembers,
    discoverNested: args.discoverNested,
    discoveryOptions,
    refusedMembers
  })
}
