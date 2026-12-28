import type { editor } from 'monaco-editor'
import type { GitBlameResult } from '../../../../../shared/git/blame/git-blame-types'
import {
  commitIndexForHeadLine,
  mapBufferLinesToHead,
  type splitBlameLines,
  UNCOMMITTED_LINE
} from './blame-line-mapping'
import type { LineBlame } from './git-blame-line-store'

export type ReadyBlame = Extract<GitBlameResult, { kind: 'ready' }>
export type BlameLines = { blame: ReadyBlame; headLines: ReturnType<typeof splitBlameLines> }
export type BlameLineMapping = {
  model: editor.ITextModel
  versionId: number
  lines: Int32Array | null
}

/**
 * Blame for a 1-based model line. The buffer is remapped onto the blamed text only when the model
 * or its content changed; pass the returned mapping back in as the cache.
 */
export function lineBlameForModelLine(
  loaded: BlameLines,
  model: editor.ITextModel,
  lineNumber: number,
  cached: BlameLineMapping | null
): { line: LineBlame | null; mapping: BlameLineMapping } {
  const versionId = model.getAlternativeVersionId()
  const mapping =
    cached?.model === model && cached.versionId === versionId
      ? cached
      : { model, versionId, lines: mapBufferLinesToHead(loaded.headLines, model.getLinesContent()) }
  const headLine = mapping.lines?.[lineNumber - 1]
  if (headLine === undefined) {
    return { line: null, mapping }
  }
  if (headLine === UNCOMMITTED_LINE) {
    return { line: { kind: 'uncommitted' }, mapping }
  }
  const commit = loaded.blame.commits[commitIndexForHeadLine(loaded.blame.ranges, headLine)]
  return { line: commit ? { kind: 'commit', commit } : null, mapping }
}

/**
 * Whether a reload reply leaves the loaded blame of the same file valid. Only a failed `focus`
 * reload keeps it: after a status change the baseline may have moved.
 */
export function keepsLoadedBlame(
  result: GitBlameResult,
  loadedHeadOid: string,
  reason: 'focus' | 'status' | 'headMoved'
): boolean {
  return (
    result.kind === 'unchanged' ||
    (result.kind === 'unavailable' && reason === 'focus') ||
    (result.kind === 'ready' && result.headOid === loadedHeadOid)
  )
}
