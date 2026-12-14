import { describe, expect, it } from 'vitest'
import { gitGraphTarget, gitGraphTabIdentity, isMemberGitGraphTabId } from './git-graph-target'

const WORKSPACE = 'anchor::/work/app'

describe('Git Graph tab identity', () => {
  it("collapses the anchor checkout to the workspace's own graph tab", () => {
    const anchor = gitGraphTarget(
      WORKSPACE,
      { rootPath: '/work/app/', displayName: 'app' },
      '/work/app'
    )

    expect(anchor).toEqual({ worktreeId: WORKSPACE })
    expect(gitGraphTabIdentity(anchor)).toMatchObject({
      tabId: 'anchor::/work/app::git-graph',
      filterKey: 'anchor::/work/app'
    })
  })

  it('gives each member repository its own tab, title and ref filter', () => {
    const api = gitGraphTabIdentity(
      gitGraphTarget(WORKSPACE, { rootPath: '/work/api', displayName: 'api' }, '/work/app')
    )
    const web = gitGraphTabIdentity(
      gitGraphTarget(WORKSPACE, { rootPath: '/work/web', displayName: 'web' }, '/work/app')
    )

    expect(api).toMatchObject({
      tabId: 'anchor::/work/app::git-graph::member:/work/api',
      filterKey: 'anchor::/work/app::git-graph::member:/work/api'
    })
    expect(web).toMatchObject({
      tabId: 'anchor::/work/app::git-graph::member:/work/web',
      filterKey: 'anchor::/work/app::git-graph::member:/work/web'
    })
    expect(api.title).toContain('api')
    expect(web.title).toContain('web')
    expect(isMemberGitGraphTabId('anchor::/work/app::git-graph::member:/work/api')).toBe(true)
    expect(isMemberGitGraphTabId('anchor::/work/app::git-graph')).toBe(false)
  })

  it('matches Windows member paths across separators and drive-letter case', () => {
    const spellings = ['C:\\Work\\API\\', 'c:/work/api', 'C:/WORK/Api']

    for (const rootPath of spellings) {
      const target = gitGraphTarget('repo::C:\\work\\app', { rootPath, displayName: 'api' })
      expect(gitGraphTabIdentity(target).tabId).toBe(
        'repo::C:\\work\\app::git-graph::member:c:/work/api'
      )
    }
    expect(
      gitGraphTarget(
        'repo::C:\\work\\app',
        { rootPath: 'C:\\WORK\\App', displayName: 'app' },
        'c:/work/app/'
      )
    ).toEqual({ worktreeId: 'repo::C:\\work\\app' })
  })

  it('keeps POSIX and WSL member paths byte-exact', () => {
    const tabId = (rootPath: string) =>
      gitGraphTabIdentity(gitGraphTarget(WORKSPACE, { rootPath, displayName: 'repo' })).tabId

    expect(tabId('/work/API')).toBe('anchor::/work/app::git-graph::member:/work/API')
    // NFC "é" and NFD "e\u0301" are distinct directories on Linux.
    expect(tabId('/work/caf\u00e9')).toBe('anchor::/work/app::git-graph::member:/work/caf\u00e9')
    expect(tabId('/work/cafe\u0301')).toBe('anchor::/work/app::git-graph::member:/work/cafe\u0301')
    // WSL folds only the distro; the Linux tail stays case-sensitive.
    expect(tabId('\\\\wsl.localhost\\Ubuntu\\home\\Me\\API')).toBe(
      'anchor::/work/app::git-graph::member://wsl/ubuntu/home/Me/API'
    )
  })
})
