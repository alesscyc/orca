import { editorPlacementIntent } from '../tabs/editor-placement-intent'
import type { EditorGet, EditorSet } from '../types/editor-set-get'
import type { EditorSlice } from '../types/editor-slice'
import type { OpenFile } from '../types/open-file'
import type { DiffSource } from '../../../../../../shared/editor/views/editor-tab-view-types'
import {
  normalizeRelativePath,
  normalizeRuntimePathForComparison
} from '../../../../../../shared/file-access/cross-platform-path'
import { withDiffTabFileQualifier } from '../../../../../../shared/workspace-session/workspace-session-pane-ownership'
import { stagedRenameSource } from '../../../../../../shared/git/status/git-status-staged-rename-source'
import { buildDiffEditorFileId, withDiffContentReloadRequest } from '../file-ids/editor-file-ids'
import { editorOpenOwner, qualifyEditorContentId } from './editor-open-owner'
import {
  buildEditorActiveResult,
  resolveEditorOpenTargetGroupId
} from '../tabs/editor-open-target-group'
import { resolveEditorPreviewIntent } from '../tabs/editor-preview-tab-setting'
import {
  getReplaceablePreviewFileId,
  openWorkspaceEditorItem,
  removeEditorStateForReplacedPreview
} from '../tabs/workspace-editor-item'

/**
 * Repos of one multi-repo workspace can list different files under the same relative path; the
 * second such file gets a file-qualified id so it never takes over the first one's tab.
 */
function diffTabIdForFile(
  openFiles: readonly OpenFile[],
  pathId: string,
  filePath: string
): string {
  const fileKey = normalizeRuntimePathForComparison(filePath)
  const qualifiedId = withDiffTabFileQualifier(pathId, fileKey)
  if (openFiles.some((file) => file.id === qualifiedId)) {
    return qualifiedId
  }
  const holder = openFiles.find((file) => file.id === pathId)
  return !holder || normalizeRuntimePathForComparison(holder.filePath) === fileKey
    ? pathId
    : qualifiedId
}

export function createOpenUnstagedDiff(
  set: EditorSet,
  get: EditorGet
): Pick<EditorSlice, 'openDiff'> {
  return {
    openDiff: (worktreeId, filePath, relativePath, language, staged, options) => {
      const placementId = options?.placementWorkspaceId ?? worktreeId
      const intent = editorPlacementIntent(get, placementId)
      const isPreview = resolveEditorPreviewIntent(get(), options?.preview)
      const selection = options?.selection
      let editorItemTargetGroupId = options?.targetGroupId
      let editorItemFileId = ''
      set((s) => {
        const contentOwner = editorOpenOwner(s, worktreeId, options)
        const { runtimeEnvironmentId } = contentOwner
        const diffSource: DiffSource = staged ? 'staged' : 'unstaged'
        let branchOldPath = staged ? options?.oldPath : undefined
        // Callers such as `orca file diff --staged` may omit oldPath; the held status supplies it.
        if (staged && !branchOldPath) {
          const heldPath = normalizeRelativePath(relativePath, filePath)
          branchOldPath = stagedRenameSource(
            s.gitStatusByWorktree[worktreeId]?.find(
              (entry) => entry.area === 'staged' && entry.path === heldPath
            )
          )
        }
        const pathId = qualifyEditorContentId(
          buildDiffEditorFileId(worktreeId, diffSource, relativePath, runtimeEnvironmentId),
          undefined,
          contentOwner.operationProvenance?.generation.route.executionHostId ?? undefined
        )
        const id = diffTabIdForFile(s.openFiles, pathId, filePath)
        intent.register(id)
        editorItemFileId = id
        const targetGroupId =
          resolveEditorOpenTargetGroupId(s, placementId, options?.targetGroupId) ?? undefined
        editorItemTargetGroupId = targetGroupId
        const activeResult = selection === 'none' ? {} : buildEditorActiveResult(s, placementId, id)
        const existing = s.openFiles.find((f) => f.id === id)
        if (existing) {
          const updatedPreview = isPreview ? existing.isPreview : false
          const reopenedDiff = withDiffContentReloadRequest({
            ...existing,
            mode: 'diff' as const,
            diffSource,
            branchOldPath,
            conflict: undefined,
            skippedConflicts: undefined,
            conflictReview: undefined,
            isPreview: updatedPreview,
            ...contentOwner
          })
          return {
            openFiles: s.openFiles.map((f) => (f.id === id ? reopenedDiff : f)),
            ...activeResult
          }
        }
        const newFile: OpenFile = {
          id,
          filePath,
          relativePath,
          worktreeId,
          language,
          isDirty: false,
          mode: 'diff',
          diffSource,
          branchOldPath,
          conflict: undefined,
          skippedConflicts: undefined,
          conflictReview: undefined,
          isPreview: isPreview || undefined,
          ...contentOwner
        }
        if (isPreview) {
          const replaceablePreviewId = getReplaceablePreviewFileId(s, placementId, targetGroupId)
          const replaceablePreviewIndex = s.openFiles.findIndex(
            (file) => file.id === replaceablePreviewId
          )
          if (replaceablePreviewIndex !== -1) {
            return {
              openFiles: s.openFiles.map((file, index) =>
                index === replaceablePreviewIndex ? newFile : file
              ),
              ...removeEditorStateForReplacedPreview(s, s.openFiles[replaceablePreviewIndex], id),
              ...activeResult
            }
          }
        }
        return {
          openFiles: [...s.openFiles, newFile],
          ...activeResult
        }
      })
      intent.finish(() =>
        openWorkspaceEditorItem(
          get(),
          editorItemFileId,
          placementId,
          relativePath,
          'diff',
          isPreview,
          editorItemTargetGroupId,
          selection
        )
      )
    }
  }
}
