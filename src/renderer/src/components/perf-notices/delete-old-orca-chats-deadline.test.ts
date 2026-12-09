import { afterEach, expect, it, vi } from 'vitest'
import { requestOldOrcaChatDeletion } from './DeleteOldOrcaChatsDialog'
import type { OldOrcaChatsDeletion } from '../../../../shared/workspace-cleanup/old-orca-chats'

vi.mock('@/store/index', () => ({
  useAppStore: { getState: () => ({ settings: { deleteOrcaChatsWithWorkspace: true } }) }
}))

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('settles a local deletion after ten minutes without waiting for the IPC reply', async () => {
  vi.useFakeTimers()
  const reply = Promise.withResolvers<{ ok: true; result: OldOrcaChatsDeletion }>()
  vi.stubGlobal('window', { api: { runtime: { call: () => reply.promise } } })
  const result = requestOldOrcaChatDeletion('preview')
  await vi.advanceTimersByTimeAsync(600_000)
  expect(await result).toEqual({ status: 'still-deleting' })
  reply.resolve({ ok: true, result: { status: 'done', deleted: 1, bytes: 1024, left: 0 } })
})
