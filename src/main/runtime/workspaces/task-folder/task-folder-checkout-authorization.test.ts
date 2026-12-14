import fs from 'node:fs/promises'
import { afterEach, expect, it, vi } from 'vitest'
import { canonicalRootsFor } from './task-folder-checkout-authorization'

afterEach(() => {
  vi.restoreAllMocks()
})

it("never resolves another WSL distro's root, which would boot that stopped distro", async () => {
  const realpath = vi.spyOn(fs, 'realpath').mockImplementation(async (root) => String(root))

  const roots = await canonicalRootsFor(
    ['\\\\wsl.localhost\\Other\\home\\me', '//wsl$/ubuntu/home/me/app', 'C:\\code'],
    ['\\\\wsl.localhost\\Ubuntu\\home\\me\\app\\api']
  )

  expect(roots).toEqual(['//wsl$/ubuntu/home/me/app', 'C:\\code'])
  expect(realpath.mock.calls.map(([root]) => root)).toEqual([
    '//wsl$/ubuntu/home/me/app',
    'C:\\code'
  ])
})
