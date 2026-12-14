import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { afterEach, describe, expect, it } from 'vitest'
import type { RpcContext } from '../../../core'
import { GIT_METHODS } from './git'
import { OrcaRuntimeService } from '../../../../orca-runtime'
import { partialRuntimeStore } from '../../../../construction/test-context/runtime-store-partial-fixture'
import type { WorktreeMeta } from '../../../../../../shared/worktree/meta-types'
import { authorizeRuntimeGitMemberRoot } from '../../../../integrations/git/runtime-git-member-root'

const execFileAsync = promisify(execFile)
const NOT_A_MEMBER = /^Access denied: not a Git member of this workspace$/

async function git(cwd: string, ...args: string[]): Promise<string> {
  return (await execFileAsync('git', args, { cwd })).stdout.trim()
}

async function initGitRepo(dir: string, subject: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true })
  await git(dir, 'init', '-b', 'main')
  await git(dir, 'config', 'user.email', 'test@orca.local')
  await git(dir, 'config', 'user.name', 'Orca Test')
  await fs.writeFile(path.join(dir, 'a.txt'), `${subject}\n`, 'utf8')
  await git(dir, 'add', '.')
  await git(dir, 'commit', '-m', subject)
}

function callMethod(name: string, params: unknown, runtime: unknown): Promise<unknown> {
  const method = GIT_METHODS.find((entry) => entry.name === name)!
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the handlers read only `runtime`.
  const context = { runtime } as unknown as RpcContext
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: params match the method's schema.
  const handler = method.handler as (input: unknown, ctx: RpcContext) => Promise<unknown>
  return handler(method.params ? method.params.parse(params) : params, context)
}

describe('member-scoped Git Graph RPCs', () => {
  const tempDirs: string[] = []
  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  async function setup() {
    const anchor = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'orca-gm-anchor-')))
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'orca-gm-task-')))
    tempDirs.push(anchor, root)
    const memberPath = path.join(root, 'api')
    // A repo beside the member inside the Task Folder that the workspace never recorded.
    const strayPath = path.join(root, 'stray')
    await initGitRepo(memberPath, 'member commit')
    await initGitRepo(strayPath, 'stray commit')
    const repo = {
      id: 'anchor',
      path: anchor,
      displayName: 'anchor',
      badgeColor: 'blue',
      addedAt: 1,
      kind: 'folder' as const
    }
    const worktreeId = `anchor::${anchor}::workspace:task-1`
    const rows: Record<string, WorktreeMeta> = {
      [worktreeId]: {
        instanceId: 'task-1',
        hostId: 'local',
        displayName: 'task',
        comment: '',
        linkedIssue: null,
        linkedPR: null,
        linkedLinearIssue: null,
        isArchived: false,
        isUnread: false,
        isPinned: false,
        sortOrder: 0,
        lastActivityAt: 0,
        taskFolderRoot: root,
        taskFolderMembers: [
          {
            memberId: 'api',
            displayName: 'api',
            kind: 'git',
            sourcePath: memberPath,
            checkoutPath: memberPath,
            relativePath: 'api'
          }
        ]
      }
    }
    const runtime = new OrcaRuntimeService(
      partialRuntimeStore({
        getRepos: () => [repo],
        getRepo: (id) => (id === repo.id ? repo : undefined),
        getAllWorktreeMeta: () => rows,
        getWorktreeMeta: (id) => rows[id],
        getWorktreeMetaForHost: (id, host) => (host === 'local' ? rows[id] : undefined),
        setWorktreeMeta: (target, updates) => (rows[target.id] = { ...rows[target.id], ...updates })
      })
    )
    return { runtime, worktree: `id:${worktreeId}`, memberPath, strayPath, root }
  }

  it("reads and writes a recorded member repository's history", async () => {
    const { runtime, worktree, memberPath } = await setup()
    const head = await git(memberPath, 'rev-parse', 'HEAD')

    const history = await callMethod(
      'git.history',
      { worktree, memberRootPath: memberPath, refs: 'all' },
      runtime
    )
    await callMethod(
      'git.createBranch',
      { worktree, memberRootPath: memberPath, name: 'from-graph', startPoint: head },
      runtime
    )

    expect(history).toMatchObject({ items: [{ id: head, subject: 'member commit' }] })
    expect(await git(memberPath, 'rev-parse', 'refs/heads/from-graph')).toBe(head)
  })

  it('refuses repositories that are not members of the workspace', async () => {
    const { runtime, worktree, memberPath, strayPath, root } = await setup()
    const strayHead = await git(strayPath, 'rev-parse', 'HEAD')
    const outsiders = [
      strayPath,
      // Raw traversal, as a client may send it, must land on the same refusal.
      `${memberPath}${path.sep}..${path.sep}stray`,
      root
    ]

    for (const memberRootPath of outsiders) {
      await expect(
        callMethod('git.history', { worktree, memberRootPath }, runtime)
      ).rejects.toThrow(NOT_A_MEMBER)
      await expect(callMethod('git.refs', { worktree, memberRootPath }, runtime)).rejects.toThrow(
        NOT_A_MEMBER
      )
      await expect(
        callMethod(
          'git.createBranch',
          { worktree, memberRootPath, name: 'escape', startPoint: strayHead },
          runtime
        )
      ).rejects.toThrow(NOT_A_MEMBER)
      await expect(
        callMethod('git.cherryPick', { worktree, memberRootPath, commitId: strayHead }, runtime)
      ).rejects.toThrow(NOT_A_MEMBER)
    }
    expect(await git(strayPath, 'for-each-ref', 'refs/heads/escape')).toBe('')
  })

  it('refuses a workspace twin that this host only relays', async () => {
    const { memberPath, root } = await setup()
    const target = {
      worktree: {
        id: 'twin',
        path: root,
        taskFolderRoot: root,
        taskFolderMembers: [
          {
            memberId: 'api',
            displayName: 'api',
            kind: 'git' as const,
            sourcePath: memberPath,
            checkoutPath: memberPath,
            relativePath: 'api'
          }
        ]
      },
      executionHostId: 'ssh:box' as const
    }
    const host = {
      getAuthorizedRoots: async () => [root]
    }

    await expect(authorizeRuntimeGitMemberRoot(host, target, memberPath)).rejects.toThrow(
      /^Access denied: member repositories are not available for this workspace host$/
    )
  })

  it("admits only repositories nested inside a folder workspace's own folder", async () => {
    const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'orca-gm-folder-')))
    tempDirs.push(base)
    const folder = path.join(base, 'folder')
    const nested = path.join(folder, 'libs', 'core')
    const sibling = path.join(base, 'sibling')
    await initGitRepo(nested, 'nested commit')
    await initGitRepo(sibling, 'sibling commit')
    const target = {
      worktree: { id: 'folder:F', path: folder },
      executionHostId: 'local' as const
    }
    const host = { getAuthorizedRoots: async () => [base] }

    await expect(authorizeRuntimeGitMemberRoot(host, target, nested)).resolves.toBe(nested)
    for (const outsider of [sibling, `${folder}${path.sep}..${path.sep}sibling`]) {
      await expect(authorizeRuntimeGitMemberRoot(host, target, outsider)).rejects.toThrow(
        /^Access denied: repository is outside this folder workspace$/
      )
    }
    // A nested `.git` file pointing at a repository outside the folder must not lend Git that repo.
    const pointer = path.join(folder, 'pointer')
    await fs.mkdir(pointer)
    await fs.writeFile(path.join(pointer, '.git'), `gitdir: ${path.join(sibling, '.git')}\n`)
    await expect(authorizeRuntimeGitMemberRoot(host, target, pointer)).rejects.toThrow(
      /^Access denied: repository Git directory is outside this folder workspace$/
    )
    // A plain workspace id is not a folder workspace: nested repos are not its members.
    await expect(
      authorizeRuntimeGitMemberRoot(
        host,
        { ...target, worktree: { id: 'repo::x', path: folder } },
        nested
      )
    ).rejects.toThrow(NOT_A_MEMBER)
  })
})
