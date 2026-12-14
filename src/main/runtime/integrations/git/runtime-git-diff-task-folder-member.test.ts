import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { RuntimeGitDiffCommands } from './runtime-git-diff-commands'
import type { RuntimeGitCommandHost, RuntimeGitTarget } from './runtime-git-command-target'

let base: string | null = null
afterEach(() => {
  if (base) {
    rmSync(base, { recursive: true, force: true })
  }
  base = null
})

function git(cwd: string, ...args: string[]): void {
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd })
}

function repoWithChange(path: string, committed: string, working: string): void {
  mkdirSync(path, { recursive: true })
  git(path, 'init', '-q')
  writeFileSync(join(path, 'x.ts'), committed)
  git(path, 'add', '.')
  git(path, 'commit', '-qm', 'init')
  writeFileSync(join(path, 'x.ts'), working)
}

it('diffs a recorded Task Folder member checkout and refuses any other root', async () => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'orca-runtime-task-folder-diff-')))
  const taskRoot = join(base, 'task')
  const anchor = join(taskRoot, 'web')
  const member = join(taskRoot, 'api')
  const unrecorded = join(base, 'elsewhere')
  repoWithChange(anchor, 'anchor\n', 'ANCHOR\n')
  repoWithChange(member, 'a\nb\n', 'a\nB\n')
  repoWithChange(unrecorded, 'secret\n', 'SECRET\n')
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: git.diff reads only these worktree fields.
  const target = {
    worktree: {
      id: 'repo::task',
      path: anchor,
      taskFolderRoot: taskRoot,
      taskFolderMembers: [
        {
          memberId: 'api',
          displayName: 'api',
          kind: 'git',
          sourcePath: join(base, 'parent', 'api'),
          checkoutPath: member,
          relativePath: 'api'
        }
      ]
    },
    executionHostId: 'local'
  } as unknown as RuntimeGitTarget
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: git.diff only resolves its target.
  const host = {
    resolveRuntimeGitTarget: async () => target,
    getAuthorizedRoots: async () => [taskRoot]
  } as unknown as RuntimeGitCommandHost
  const commands = new RuntimeGitDiffCommands(host)
  const diff = (memberRoot?: string, filePath = 'x.ts'): Promise<unknown> =>
    commands.getRuntimeGitDiff(
      'id:repo::task',
      filePath,
      false,
      true,
      undefined,
      undefined,
      undefined,
      memberRoot
    )

  await expect(diff(member)).resolves.toMatchObject({
    originalContent: 'a\nb\n',
    modifiedContent: 'a\nB\n'
  })
  await expect(diff()).resolves.toMatchObject({ modifiedContent: 'ANCHOR\n' })
  await expect(diff(unrecorded)).rejects.toThrow('Access denied')
  await expect(diff(taskRoot)).rejects.toThrow('Access denied')
  symlinkSync(unrecorded, join(member, 'escape'), process.platform === 'win32' ? 'junction' : 'dir')
  await expect(diff(member, 'escape/x.ts')).rejects.toThrow('Access denied')
  await expect(diff(member, 'missing/new.ts')).resolves.toMatchObject({
    kind: 'text',
    originalContent: '',
    modifiedContent: ''
  })
})

it("diffs a project root workspace's configured member linked from outside it", async () => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'orca-runtime-root-member-diff-')))
  const anchor = join(base, 'app')
  const linked = join(base, 'shared')
  const unconfigured = join(base, 'other')
  repoWithChange(anchor, 'anchor\n', 'ANCHOR\n')
  repoWithChange(linked, 'a\n', 'A\n')
  repoWithChange(unconfigured, 'secret\n', 'SECRET\n')
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: git.diff reads only these worktree fields.
  const target = {
    worktree: { id: `repo::${anchor}`, path: anchor },
    executionHostId: 'local'
  } as unknown as RuntimeGitTarget
  const linkedMember = {
    memberId: 'shared',
    displayName: 'shared',
    kind: 'git' as const,
    sourcePath: linked,
    checkoutPath: linked,
    relativePath: 'shared'
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: git.diff only resolves its target and members.
  const host = {
    resolveRuntimeGitTarget: async () => target,
    getAuthorizedRoots: async () => [anchor, linked],
    resolveTaskFolderTarget: (worktreeId: string) =>
      worktreeId === `repo::${anchor}` ? { taskFolderRoot: anchor, members: [linkedMember] } : null
  } as unknown as RuntimeGitCommandHost
  const commands = new RuntimeGitDiffCommands(host)
  const diff = (memberRoot: string): Promise<unknown> =>
    commands.getRuntimeGitDiff(
      `id:repo::${anchor}`,
      'x.ts',
      false,
      true,
      undefined,
      undefined,
      undefined,
      memberRoot
    )

  await expect(diff(linked)).resolves.toMatchObject({ modifiedContent: 'A\n' })
  await expect(diff(unconfigured)).rejects.toThrow('Access denied')
})
