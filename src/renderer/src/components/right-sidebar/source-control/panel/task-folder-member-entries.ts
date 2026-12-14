import type {
  MultiRepoFileChange,
  MultiRepoRepositoryStatus
} from '../../../../../../shared/project/source-control/multi-repo-source-control-types'
import { parseStatusChar } from '../../../../../../shared/git/status/git-status-porcelain-parser'
import {
  isWindowsAbsolutePathLike,
  normalizeRuntimePathSeparators,
  relativePathInsideRoot
} from '../../../../../../shared/file-access/cross-platform-path'
import type { FlatEntry } from '../listing/use-selection'

export type TaskFolderMemberEntries = {
  /** The path the entries' paths are relative to; opening joins the two into the file's absolute path. */
  basePath: string
  /** Same order as `repo.changes`. */
  entries: FlatEntry[]
}

function toFlatEntry(change: MultiRepoFileChange, pathPrefix: string): FlatEntry {
  const qualify = (memberPath: string): string =>
    pathPrefix ? `${pathPrefix}/${memberPath}` : memberPath
  const path = qualify(change.path)
  // Only a staged-only change opens HEAD-vs-index; a change with working-tree edits opens those.
  const area = change.untracked
    ? 'untracked'
    : change.staged && !change.unstaged
      ? 'staged'
      : 'unstaged'
  const status =
    area === 'untracked'
      ? 'untracked'
      : parseStatusChar(area === 'staged' ? change.indexStatus : change.worktreeStatus)
  return {
    key: `${area}::${path}`,
    area,
    entry: { path, status, area, ...(change.oldPath ? { oldPath: qualify(change.oldPath) } : {}) }
  }
}

/** The filesystem root a path lives under, in the path's own spelling: `//host/share/`, `C:/`, or `/`. */
function filesystemRootOf(value: string): string | null {
  const path = isWindowsAbsolutePathLike(value) ? normalizeRuntimePathSeparators(value) : value
  const unc = /^\/\/[^/]+\/[^/]+/.exec(path)
  if (unc) {
    return `${unc[0]}/`
  }
  const drive = /^[A-Za-z]:\//.exec(path)
  if (drive) {
    return drive[0]
  }
  return path.startsWith('/') ? '/' : null
}

/**
 * A repo outside the Task Folder root is listed by its full path under its filesystem root, so its
 * rows never read as a repo inside the root. Same paths on different drives or shares stay apart by
 * file path: diff tabs key on it when relative paths match.
 */
function outsideRepoBase(repoRoot: string): { basePath: string; prefix: string } {
  const fsRoot = filesystemRootOf(repoRoot)
  const prefix = fsRoot ? relativePathInsideRoot(fsRoot, repoRoot) : null
  return fsRoot && prefix ? { basePath: fsRoot, prefix } : { basePath: repoRoot, prefix: '' }
}

/**
 * A member repo's changes as Source Control rows, with paths relative to the Task Folder root (or, for
 * a repo linked from outside it, to its filesystem root) so same-named files in different repos
 * (anchor included) never share a tab.
 */
export function taskFolderMemberEntries(args: {
  taskFolderRoot: string
  repo: Pick<MultiRepoRepositoryStatus, 'rootPath' | 'changes'>
}): TaskFolderMemberEntries {
  const { taskFolderRoot, repo } = args
  const insidePrefix = relativePathInsideRoot(taskFolderRoot, repo.rootPath)
  const { basePath, prefix } =
    insidePrefix === null
      ? outsideRepoBase(repo.rootPath)
      : { basePath: taskFolderRoot, prefix: insidePrefix }
  return {
    basePath,
    entries: repo.changes.map((change) => toFlatEntry(change, prefix))
  }
}
