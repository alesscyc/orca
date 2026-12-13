import { describe, expect, it } from 'vitest'
import { resolveDiffBlameRevisions } from './diff-blame-revisions'

const PARENT = 'a'.repeat(40)
const COMMIT = 'b'.repeat(40)
const BASE = 'c'.repeat(40)
const MERGE_BASE = 'd'.repeat(40)
const HEAD_OID = 'e'.repeat(40)

const commitCompare = { commitOid: COMMIT, parentOid: PARENT }
const branchCompare = { baseOid: BASE, mergeBase: MERGE_BASE, headOid: HEAD_OID }

describe('resolveDiffBlameRevisions', () => {
  it('blames both sides of an uncommitted or Changes-mode diff against HEAD', () => {
    const expected = {
      original: { rev: 'HEAD', path: 'src/a.ts' },
      modified: { rev: 'HEAD', path: 'src/a.ts' }
    }
    expect(resolveDiffBlameRevisions({ diffSource: undefined, path: 'src/a.ts' })).toEqual(expected)
    expect(resolveDiffBlameRevisions({ diffSource: 'unstaged', path: 'src/a.ts' })).toEqual(
      expected
    )
  })

  it('blames both sides of a renamed file at its old path, where HEAD has the file', () => {
    const expected = {
      original: { rev: 'HEAD', path: 'old.ts' },
      modified: { rev: 'HEAD', path: 'old.ts' }
    }
    expect(
      resolveDiffBlameRevisions({ diffSource: 'staged', path: 'new.ts', oldPath: 'old.ts' })
    ).toEqual(expected)
    expect(
      resolveDiffBlameRevisions({ diffSource: 'unstaged', path: 'new.ts', oldPath: 'old.ts' })
    ).toEqual(expected)
    expect(
      resolveDiffBlameRevisions({
        diffSource: 'combined-uncommitted',
        path: 'new.ts',
        oldPath: 'old.ts',
        area: 'staged'
      })
    ).toEqual(expected)
  })

  it('blames a commit diff at the parent and the commit, following a rename', () => {
    for (const diffSource of ['commit', 'combined-commit'] as const) {
      expect(
        resolveDiffBlameRevisions({ diffSource, commitCompare, path: 'new.ts', oldPath: 'old.ts' })
      ).toEqual({
        original: { rev: PARENT, path: 'old.ts' },
        modified: { rev: COMMIT, path: 'new.ts' }
      })
    }
  })

  it('has no original side for a root commit', () => {
    expect(
      resolveDiffBlameRevisions({
        diffSource: 'commit',
        commitCompare: { commitOid: COMMIT, parentOid: null },
        path: 'a.ts'
      })
    ).toEqual({ original: null, modified: { rev: COMMIT, path: 'a.ts' } })
  })

  it('blames a branch diff at the merge base and the compared head, following a rename', () => {
    for (const diffSource of ['branch', 'combined-branch'] as const) {
      expect(
        resolveDiffBlameRevisions({ diffSource, branchCompare, path: 'new.ts', oldPath: 'old.ts' })
      ).toEqual({
        original: { rev: MERGE_BASE, path: 'old.ts' },
        modified: { rev: HEAD_OID, path: 'new.ts' }
      })
    }
  })

  it('falls back to the base oid without a merge base, and to HEAD without a head oid', () => {
    expect(
      resolveDiffBlameRevisions({
        diffSource: 'branch',
        branchCompare: { baseOid: BASE, mergeBase: null, headOid: null },
        path: 'a.ts'
      })
    ).toEqual({ original: { rev: BASE, path: 'a.ts' }, modified: { rev: 'HEAD', path: 'a.ts' } })
  })

  it('splits combined-all sections into uncommitted and branch sections by their area', () => {
    expect(
      resolveDiffBlameRevisions({
        diffSource: 'combined-all',
        branchCompare,
        path: 'a.ts',
        area: 'unstaged'
      })
    ).toEqual({ original: { rev: 'HEAD', path: 'a.ts' }, modified: { rev: 'HEAD', path: 'a.ts' } })
    expect(
      resolveDiffBlameRevisions({ diffSource: 'combined-all', branchCompare, path: 'a.ts' })
    ).toEqual({
      original: { rev: MERGE_BASE, path: 'a.ts' },
      modified: { rev: HEAD_OID, path: 'a.ts' }
    })
  })

  it('hides blame when a commit or branch diff lost its comparison', () => {
    expect(resolveDiffBlameRevisions({ diffSource: 'commit', path: 'a.ts' })).toEqual({
      original: null,
      modified: null
    })
    expect(resolveDiffBlameRevisions({ diffSource: 'branch', path: 'a.ts' })).toEqual({
      original: null,
      modified: null
    })
  })
})
