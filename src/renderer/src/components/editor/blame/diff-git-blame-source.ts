import type { OpenFile } from '@/store/slices/editor/types/open-file'
import { isAbsolutePathLike } from '../view-mode/editor-panel-file-mode'
import type { DiffSection } from '../diff/sections/diff-section-types'
import { resolveDiffBlameRevisions, type DiffBlameRevisions } from './diff-blame-revisions'

/**
 * What a diff editor blames for the status bar. `fileId` is the tab the status bar follows;
 * `rootPath` is the absolute directory the revision paths are relative to. `lazy` editors run git
 * only once one of their panes is focused, so a combined diff doesn't blame every file it mounts.
 */
export type DiffGitBlameSource = {
  fileId: string
  rootPath: string
  revisions: DiffBlameRevisions
  lazy: boolean
}

/** A single-file diff tab or an editor tab in Changes mode. */
export function diffGitBlameSourceForTab(file: OpenFile): DiffGitBlameSource | null {
  if (
    (file.mode !== 'edit' && file.mode !== 'diff') ||
    file.isUntitled ||
    file.relativePath === file.filePath ||
    isAbsolutePathLike(file.relativePath) ||
    file.filePath.length <= file.relativePath.length
  ) {
    return null
  }
  return {
    fileId: file.id,
    rootPath: file.filePath.slice(0, file.filePath.length - file.relativePath.length - 1),
    revisions: resolveDiffBlameRevisions({
      // Changes mode diffs HEAD against the live buffer, whatever source the tab once had.
      diffSource: file.mode === 'edit' ? undefined : file.diffSource,
      commitCompare: file.commitCompare,
      branchCompare: file.branchCompare,
      path: file.relativePath,
      oldPath: file.mode === 'edit' ? undefined : file.branchOldPath
    }),
    lazy: false
  }
}

/** One file section of a combined diff tab, whose `filePath` is the worktree root. */
export function diffGitBlameSourceForSection(
  file: OpenFile,
  section: Pick<DiffSection, 'path' | 'oldPath' | 'area'>
): DiffGitBlameSource | null {
  if (file.mode !== 'diff' || !file.diffSource?.startsWith('combined-')) {
    return null
  }
  return {
    fileId: file.id,
    rootPath: file.filePath,
    revisions: resolveDiffBlameRevisions({
      diffSource: file.diffSource,
      commitCompare: file.commitCompare,
      branchCompare: file.branchCompare,
      path: section.path,
      oldPath: section.oldPath,
      area: section.area
    }),
    lazy: true
  }
}
