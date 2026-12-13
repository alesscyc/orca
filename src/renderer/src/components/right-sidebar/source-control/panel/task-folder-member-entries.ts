import type {
  MultiRepoFileChange,
  MultiRepoRepositoryStatus
} from '../../../../../../shared/project/source-control/multi-repo-source-control-types'
import { parseStatusChar } from '../../../../../../shared/git/status/git-status-porcelain-parser'
import { relativePathInsideRoot } from '../../../../../../shared/file-access/cross-platform-path'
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

/**
 * A member repo's changes as Source Control rows, with paths relative to the Task Folder root so
 * same-named files in different repos (anchor included) never share a tab.
 */
export function taskFolderMemberEntries(args: {
  taskFolderRoot: string
  repo: Pick<MultiRepoRepositoryStatus, 'rootPath' | 'changes'>
}): TaskFolderMemberEntries {
  const { taskFolderRoot, repo } = args
  const pathPrefix = relativePathInsideRoot(taskFolderRoot, repo.rootPath)
  return {
    basePath: pathPrefix === null ? repo.rootPath : taskFolderRoot,
    entries: repo.changes.map((change) => toFlatEntry(change, pathPrefix ?? ''))
  }
}
