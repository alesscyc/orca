import type { BranchCompareLike, CommitCompareLike } from '@/store/slices/editor/types/open-file'
import type { DiffSource } from '../../../../../shared/editor/views/editor-tab-view-types'
import type { GitStatusEntry } from '../../../../../shared/git/status/git-status-types'

/** `HEAD` follows the live HEAD; buffer lines are mapped onto it, so uncommitted lines read as such. */
export type DiffBlameSideRevision = { rev: string; path: string }

export type DiffBlameSide = 'original' | 'modified'

/** Each side's blame revision and worktree-relative path; null when that side has no history. */
export type DiffBlameRevisions = Record<DiffBlameSide, DiffBlameSideRevision | null>

export type DiffBlameRevisionInput = {
  /** Absent in Changes mode, which diffs HEAD against the live buffer. */
  diffSource?: DiffSource
  commitCompare?: Pick<CommitCompareLike, 'commitOid' | 'parentOid'> | null
  branchCompare?: Pick<BranchCompareLike, 'baseOid' | 'mergeBase' | 'headOid'> | null
  path: string
  oldPath?: string
  /** A combined section's status area; combined-all sections without one come from the branch. */
  area?: GitStatusEntry['area']
}

const NONE: DiffBlameRevisions = { original: null, modified: null }

/** Which revision and path each side of a diff shows, mirroring how the diff loaded its content. */
export function resolveDiffBlameRevisions(input: DiffBlameRevisionInput): DiffBlameRevisions {
  const { diffSource, path, oldPath } = input
  const basePath = oldPath ?? path
  if (diffSource === 'commit' || diffSource === 'combined-commit') {
    const compare = input.commitCompare
    if (!compare) {
      return NONE
    }
    return {
      original: compare.parentOid ? { rev: compare.parentOid, path: basePath } : null,
      modified: { rev: compare.commitOid, path }
    }
  }
  const fromBranch =
    diffSource === 'branch' ||
    diffSource === 'combined-branch' ||
    (diffSource === 'combined-all' && input.area === undefined)
  if (fromBranch) {
    const compare = input.branchCompare
    const baseRev = compare?.mergeBase ?? compare?.baseOid
    if (!compare || !baseRev) {
      return NONE
    }
    return {
      original: { rev: baseRev, path: basePath },
      modified: { rev: compare.headOid ?? 'HEAD', path }
    }
  }
  // Both sides map onto HEAD, which holds a renamed file at its old path even after unstaged edits.
  return {
    original: { rev: 'HEAD', path: basePath },
    modified: { rev: 'HEAD', path: basePath }
  }
}
