import fs from 'node:fs/promises'
import path from 'node:path'
import { parseWslUncPath } from '../../../../shared/file-access/wsl-paths'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import { isCanonicalPathContained } from './task-folder-symlink'

/** This host's filesystem roots as configured; canonicalize with `canonicalRootsFor` before comparing. */
export async function authorizedRoots(store: RuntimeStore): Promise<readonly string[]> {
  const { getAllowedRoots } =
    await import('../../../ipc/filesystem/access/filesystem-allowed-roots')
  return getAllowedRoots(store)
}

/**
 * The roots that could hold `targets`, canonicalized; unresolvable roots authorize nothing.
 * Why filter first: realpath on another distro's WSL UNC root would boot that stopped distro.
 */
export async function canonicalRootsFor(
  roots: readonly string[],
  targets: readonly string[]
): Promise<string[]> {
  const targetDistros = new Set(
    targets.flatMap((target) => parseWslUncPath(target)?.distro.toLowerCase() ?? [])
  )
  const candidates = roots.filter((root) => {
    const distro = parseWslUncPath(root)?.distro.toLowerCase()
    return distro === undefined || targetDistros.has(distro)
  })
  const resolved = await Promise.all(candidates.map((root) => fs.realpath(root).catch(() => null)))
  return resolved.filter((root): root is string => root !== null)
}

/** True when `checkoutPath` has its own real `.git`; a symlinked or missing one would lead Git elsewhere. */
export async function hasOwnGitMarker(checkoutPath: string): Promise<boolean> {
  const marker = await fs.lstat(path.join(checkoutPath, '.git')).catch(() => null)
  return Boolean(marker && !marker.isSymbolicLink() && (marker.isDirectory() || marker.isFile()))
}

/**
 * Refuses a Git member checkout that a symlink now redirects, whose own `.git` is gone (Git would
 * walk up to an enclosing repository), or that lies outside this host's authorized roots.
 */
export async function assertRealGitCheckout(
  checkoutPath: string,
  roots: readonly string[]
): Promise<void> {
  const stat = await fs.lstat(checkoutPath).catch(() => null)
  if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new Error('Access denied: repository checkout is not a real directory')
  }
  if (!(await hasOwnGitMarker(checkoutPath))) {
    throw new Error('Access denied: repository checkout has no Git marker of its own')
  }
  const real = await fs.realpath(checkoutPath)
  const canonicalRoots = await canonicalRootsFor(roots, [checkoutPath])
  if (!canonicalRoots.some((root) => isCanonicalPathContained(real, root))) {
    throw new Error('Access denied: repository checkout is outside authorized workspace roots')
  }
}
