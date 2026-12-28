import { useEffect, useMemo } from 'react'
import type { editor } from 'monaco-editor'
import { monaco } from '@/lib/editor/monaco/monaco-setup'
import { useAppStore } from '@/store/index'
import { subscribeAppStoreKeys, useAppStoreFields } from '@/store/use-app-store-keys'
import { joinGitFilePath } from '@/lib/path'
import { getRuntimeGitBlame } from '@/runtime/source-control/git/runtime-git-blame-client'
import { openFileIndex } from '@/store/slices/editor/tabs/workspace-editor-files'
import { splitBlameLines } from './blame-line-mapping'
import {
  keepsLoadedBlame,
  lineBlameForModelLine,
  type BlameLineMapping,
  type ReadyBlame
} from './blame-line-lookup'
import {
  getFocusedLineBlame,
  publishFocusedLineBlame,
  releaseFocusedLineBlame,
  type LineBlame
} from './git-blame-line-store'
import { resolveGitBlameTarget, type GitBlameTarget } from './git-blame-target'
import type { DiffBlameSide, DiffBlameSideRevision } from './diff-blame-revisions'
import type { DiffGitBlameSource } from './diff-git-blame-source'

type LoadedBlame = {
  blame: ReadyBlame
  headLines: ReturnType<typeof splitBlameLines>
  target: GitBlameTarget
}

type SideState = {
  editor: editor.ICodeEditor
  revision: DiffBlameSideRevision | null
  loaded: LoadedBlame | null
  mapping: BlameLineMapping | null
  loading: boolean
  /** Blame owed while inactive; the side loads it once it becomes active. */
  owed: boolean
  generation: number
  /** The worktree whose HEAD a `HEAD` revision follows. */
  headKey: string | null
}

/**
 * Status-bar blame for a diff editor: whichever pane has the cursor publishes its line's blame at
 * that side's revision. No inline annotations; diff editors stay uncluttered.
 */
export function useMonacoDiffGitBlame(
  diffEditor: editor.IStandaloneDiffEditor | null,
  source: DiffGitBlameSource | null
): void {
  const statusBarEnabled = useAppStoreFields(
    ['statusBarVisible', 'statusBarItems'],
    (state) => state.statusBarVisible && state.statusBarItems.includes('git-blame')
  )
  // Callers rebuild the source each render; only a different value restarts blame.
  const sourceKey = source && statusBarEnabled ? JSON.stringify(source) : null
  const stableSource = useMemo((): DiffGitBlameSource | null => {
    if (!sourceKey) {
      return null
    }
    const parsed: DiffGitBlameSource = JSON.parse(sourceKey)
    return parsed
  }, [sourceKey])

  useEffect(() => {
    if (!diffEditor || !stableSource) {
      return
    }
    const { fileId, rootPath, revisions, lazy } = stableSource
    const ownerId = diffEditor.getId()
    const makeSide = (side: DiffBlameSide, ed: editor.ICodeEditor): SideState => ({
      editor: ed,
      revision: revisions[side],
      loaded: null,
      mapping: null,
      loading: revisions[side] !== null,
      owed: false,
      generation: 0,
      headKey: null
    })
    const sides: Record<DiffBlameSide, SideState> = {
      original: makeSide('original', diffEditor.getOriginalEditor()),
      modified: makeSide('modified', diffEditor.getModifiedEditor())
    }
    let activeSide: DiffBlameSide | null = sides.original.editor.hasTextFocus()
      ? 'original'
      : lazy && !sides.modified.editor.hasTextFocus()
        ? null
        : 'modified'
    let typing = false
    let disposed = false

    const hasFocus = (): boolean =>
      sides.original.editor.hasTextFocus() || sides.modified.editor.hasTextFocus()

    const isFrontFile = (state: { activeTabType: string; activeFileId: string | null }): boolean =>
      state.activeTabType === 'editor' && state.activeFileId === fileId

    // Lazy sections publish only once focused; a single diff also takes over a released or
    // other-file blame as the front tab, but never from a live split pane of itself.
    const isActive = (): boolean => {
      if (!activeSide) {
        return false
      }
      const current = getFocusedLineBlame()
      return (
        hasFocus() ||
        current?.ownerId === ownerId ||
        (!lazy &&
          useAppStore.getState().activeFileId === fileId &&
          (!current || current.fileId !== fileId || current.released))
      )
    }

    const lineBlameAtCursor = (side: SideState): LineBlame | null => {
      const model = side.editor.getModel()
      const position = side.editor.getPosition()
      if (!side.loaded || !model || !position) {
        return null
      }
      const found = lineBlameForModelLine(side.loaded, model, position.lineNumber, side.mapping)
      side.mapping = found.mapping
      return found.line
    }

    const update = (): void => {
      if (!activeSide || !isActive()) {
        return
      }
      const side = sides[activeSide]
      const line = typing && activeSide === 'modified' ? null : lineBlameAtCursor(side)
      const current = getFocusedLineBlame()
      if (line) {
        const git = side.loaded?.target.git ?? null
        publishFocusedLineBlame({ ownerId, fileId, line, stale: false, released: false, git })
      } else if (current && (typing || side.loading)) {
        // Keep the last value, dimmed, so the status bar doesn't shift while typing or loading.
        publishFocusedLineBlame({ ...current, ownerId, fileId, stale: true, released: false })
      } else {
        publishFocusedLineBlame(null)
      }
    }

    const resolveTarget = (revision: DiffBlameSideRevision): GitBlameTarget | null => {
      const state = useAppStore.getState()
      const file = openFileIndex(state.openFiles).get(fileId)
      if (!file) {
        return null
      }
      // Each side resolves on its own: a renamed file's old path may sit in another child repo.
      return resolveGitBlameTarget(state, {
        ...file,
        filePath:
          revision.path === file.relativePath
            ? file.filePath
            : joinGitFilePath(rootPath, revision.path),
        relativePath: revision.path
      })
    }

    // `focus`: HEAD probably unchanged, so a failed reply keeps blame. `status`: HEAD may have
    // moved. `headMoved`: it did; hide the old baseline now.
    const load = (sideName: DiffBlameSide, reason: 'focus' | 'status' | 'headMoved'): void => {
      const side = sides[sideName]
      side.generation += 1
      const generation = side.generation
      const revision = side.revision
      const target = revision ? resolveTarget(revision) : null
      side.headKey = revision?.rev === 'HEAD' ? (target?.git.worktreeId ?? null) : null
      if (!revision || !target) {
        side.loading = false
        side.loaded = null
        side.owed = false
        update()
        return
      }
      if (reason === 'headMoved' && side.loaded) {
        side.loading = true
        side.loaded = null
        side.mapping = null
        update()
      }
      // Only the active side of a focused or front diff runs git.
      const state = useAppStore.getState()
      if (
        activeSide !== sideName ||
        (!side.editor.hasTextFocus() && !(isFrontFile(state) && isActive()))
      ) {
        side.owed = true
        return
      }
      side.owed = false
      const known = side.loaded
      const sameFile =
        known !== null &&
        known.target.git.worktreeId === target.git.worktreeId &&
        known.target.git.worktreePath === target.git.worktreePath &&
        known.target.relativePath === target.relativePath
      const knownHeadOid = sameFile ? known.blame.headOid : undefined
      side.loading = true
      void getRuntimeGitBlame(target.git, target.relativePath, {
        knownHeadOid,
        rev: revision.rev
      }).then((result) => {
        if (disposed || generation !== side.generation) {
          return
        }
        side.loading = false
        const previous = side.loaded
        const keep =
          sameFile && previous && keepsLoadedBlame(result, previous.blame.headOid, reason)
        if (keep) {
          side.loaded = { ...previous, target }
        } else {
          side.loaded =
            result.kind === 'ready'
              ? { blame: result, headLines: splitBlameLines(result.headText), target }
              : null
          side.mapping = null
        }
        update()
      })
    }

    const activate = (sideName: DiffBlameSide): void => {
      if (activeSide !== sideName) {
        typing = false
      }
      activeSide = sideName
      const side = sides[sideName]
      // Commits made elsewhere surface on refocus; a fixed revision never changes once loaded.
      if (side.owed || !side.loaded || side.revision?.rev === 'HEAD') {
        update()
        load(sideName, side.owed || !side.loaded ? 'status' : 'focus')
        return
      }
      update()
    }

    const disposables = (['original', 'modified'] as const).flatMap((sideName) => {
      const ed = sides[sideName].editor
      return [
        ed.onDidFocusEditorText(() => activate(sideName)),
        // A combined section stops owning the status bar once focus leaves both of its panes. The
        // status-bar item keeps the editor focused on press, so clicking it never blurs here.
        ed.onDidBlurEditorText(() => {
          if (lazy && !hasFocus()) {
            activeSide = null
            releaseFocusedLineBlame(ownerId)
          }
        }),
        ed.onDidChangeCursorPosition((event) => {
          if (
            sideName === 'modified' &&
            (event.reason === monaco.editor.CursorChangeReason.Explicit || event.source === 'mouse')
          ) {
            typing = false
          }
          if (activeSide !== sideName && ed.hasTextFocus()) {
            activate(sideName)
            return
          }
          if (activeSide === sideName) {
            update()
          }
        }),
        ed.onDidChangeModel(() => {
          sides[sideName].mapping = null
          if (activeSide === sideName) {
            update()
          }
        })
      ]
    })
    disposables.push(
      sides.modified.editor.onDidChangeModelContent((event) => {
        // Only the user's own typing hides blame; undo and redo restore known text.
        if (event.isUndoing || event.isRedoing) {
          typing = false
        } else if (sides.modified.editor.hasTextFocus()) {
          typing = true
        }
        if (activeSide === 'modified') {
          update()
        }
      })
    )

    let previous = useAppStore.getState()
    const unsubscribe = subscribeAppStoreKeys(
      ['activeTabType', 'activeFileId', 'gitStatusHeadByWorktree'],
      () => {
        const state = useAppStore.getState()
        const prev = previous
        previous = state
        if (isFrontFile(state) && !isFrontFile(prev) && activeSide) {
          if (sides[activeSide].owed) {
            load(activeSide, 'status')
            return
          }
          update()
        }
        for (const sideName of ['original', 'modified'] as const) {
          const headKey = sides[sideName].headKey
          const before = headKey ? prev.gitStatusHeadByWorktree[headKey] : undefined
          const after = headKey ? state.gitStatusHeadByWorktree[headKey] : undefined
          if (before !== after) {
            load(sideName, before !== undefined && after !== undefined ? 'headMoved' : 'status')
          }
        }
      }
    )

    update()
    if (activeSide) {
      load(activeSide, 'status')
    }
    return () => {
      disposed = true
      for (const disposable of disposables) {
        disposable.dispose()
      }
      unsubscribe()
      // Dimmed, not cleared: the next active editor takes it over without the status bar shifting.
      releaseFocusedLineBlame(ownerId)
    }
  }, [diffEditor, stableSource])
}
