import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TelegramPollState } from '../../shared/connector-bot-telegram-contract'
import { FakeTelegramServer } from './__tests__/fake-telegram-server'
import { TelegramPollerManager } from './telegram-poller'
import { TelegramStateStore } from './telegram-state-store'

const FAKE_TOKEN = ['100001001', `TEST_ONLY_scout_${'a'.repeat(20)}`].join(':')
const FIXED_DATE_SEC = 1_700_000_000

describe('TelegramPollerManager', () => {
  const dirs: string[] = []
  const servers: FakeTelegramServer[] = []

  afterEach(async () => {
    while (servers.length > 0) {
      await servers.pop()!.close()
    }
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  function makeStatePath(): string {
    const dir = mkdtempSync(join(tmpdir(), 'telegram-poller-'))
    dirs.push(dir)
    return join(dir, 'state.json')
  }

  it('refuses to start polling when telegram-switch is OFF by default', async () => {
    const stateStore = new TelegramStateStore(makeStatePath())
    const poller = new TelegramPollerManager({
      stateStore,
      onUpdate: async () => undefined
    })
    const prev = process.env.ORCA_TELEGRAM_CONNECTOR
    delete process.env.ORCA_TELEGRAM_CONNECTOR
    try {
      expect(
        poller.startBot({
          telegramBotId: '100001001',
          botId: 'bot-scout',
          botToken: FAKE_TOKEN,
          botUsername: 'scout_a8f29c_bot'
        })
      ).toBe(false)
    } finally {
      if (prev !== undefined) {
        process.env.ORCA_TELEGRAM_CONNECTOR = prev
      }
    }
  })

  it('delivers live blocking getUpdates, persists confirmed offset across restart, and handles 429 backoff', async () => {
    const fake = new FakeTelegramServer()
    servers.push(fake)
    const baseUrl = await fake.start()
    fake.registerBot(FAKE_TOKEN, {
      id: 100001001,
      is_bot: true,
      first_name: 'Scout',
      username: 'scout_a8f29c_bot'
    })
    fake.injectNextError(FAKE_TOKEN, 'getUpdates', {
      status: 429,
      errorCode: 429,
      description: 'Too Many Requests: retry later',
      retryAfterSec: 0
    })

    const statePath = makeStatePath()
    const stateStore = new TelegramStateStore(statePath)
    await stateStore.load()
    const received: number[] = []
    const poller = new TelegramPollerManager({
      stateStore,
      pollTimeoutSec: 1,
      baseBackoffMs: 20,
      allowWhenSwitchOff: true,
      onUpdate: async (_target, update) => {
        received.push(update.update_id)
      }
    })

    poller.startBot({
      telegramBotId: '100001001',
      botId: 'bot-scout',
      botToken: FAKE_TOKEN,
      botUsername: 'scout_a8f29c_bot',
      apiBaseUrl: baseUrl
    })

    const id1 = fake.pushUpdate(FAKE_TOKEN, {
      message: {
        message_id: 10,
        chat: { id: 500001, type: 'private' },
        from: { id: 500001, is_bot: false, first_name: 'Maya' },
        date: FIXED_DATE_SEC,
        text: 'hello'
      }
    })
    await vi.waitFor(() => {
      expect(received).toContain(id1)
      expect(stateStore.getOffset('100001001')).toBe(id1 + 1)
    })
    expect(poller.getState('100001001')).toBe('connected')
    await poller.stopAll()

    // Restart with persisted state: id1 must NOT be redelivered, only id2.
    const reloaded = new TelegramStateStore(statePath)
    await reloaded.load()
    const receivedAfterRestart: number[] = []
    const poller2 = new TelegramPollerManager({
      stateStore: reloaded,
      pollTimeoutSec: 1,
      baseBackoffMs: 20,
      allowWhenSwitchOff: true,
      onUpdate: async (_target, update) => {
        receivedAfterRestart.push(update.update_id)
      }
    })
    poller2.startBot({
      telegramBotId: '100001001',
      botId: 'bot-scout',
      botToken: FAKE_TOKEN,
      botUsername: 'scout_a8f29c_bot',
      apiBaseUrl: baseUrl
    })
    const id2 = fake.pushUpdate(FAKE_TOKEN, {
      message: {
        message_id: 11,
        chat: { id: 500001, type: 'private' },
        from: { id: 500001, is_bot: false, first_name: 'Maya' },
        date: FIXED_DATE_SEC + 1,
        text: 'second'
      }
    })
    await vi.waitFor(() => {
      expect(receivedAfterRestart).toContain(id2)
    })
    expect(receivedAfterRestart).toEqual([id2])
    await poller2.stopAll()
  })

  it('advances past a throwing update handler without stalling the loop', async () => {
    const fake = new FakeTelegramServer()
    servers.push(fake)
    const baseUrl = await fake.start()
    fake.registerBot(FAKE_TOKEN, {
      id: 100001001,
      is_bot: true,
      first_name: 'Scout',
      username: 'scout_a8f29c_bot'
    })
    const stateStore = new TelegramStateStore(makeStatePath())
    const handled: number[] = []
    const poller = new TelegramPollerManager({
      stateStore,
      pollTimeoutSec: 1,
      baseBackoffMs: 10,
      allowWhenSwitchOff: true,
      onUpdate: async (_target, update) => {
        if (update.message?.text === 'boom') {
          throw new Error(`handler failed with ${FAKE_TOKEN}`)
        }
        handled.push(update.update_id)
      }
    })
    poller.startBot({
      telegramBotId: '100001001',
      botId: 'bot-scout',
      botToken: FAKE_TOKEN,
      botUsername: 'scout_a8f29c_bot',
      apiBaseUrl: baseUrl
    })
    fake.pushUpdate(FAKE_TOKEN, {
      message: {
        message_id: 20,
        chat: { id: 500001, type: 'private' },
        from: { id: 500001, is_bot: false, first_name: 'Maya' },
        date: FIXED_DATE_SEC,
        text: 'boom'
      }
    })
    const id2 = fake.pushUpdate(FAKE_TOKEN, {
      message: {
        message_id: 21,
        chat: { id: 500001, type: 'private' },
        from: { id: 500001, is_bot: false, first_name: 'Maya' },
        date: FIXED_DATE_SEC + 1,
        text: 'after-boom'
      }
    })
    await vi.waitFor(() => {
      expect(handled).toContain(id2)
    })
    expect(poller.getState('100001001')).toBe('connected')
    expect(poller.getDiagnostics('100001001').lastError).not.toContain(FAKE_TOKEN)
    await poller.stopAll()
  })

  it('halts polling on 409/401 and restarts a halted poller via startBot without stopBot', async () => {
    const fake = new FakeTelegramServer()
    servers.push(fake)
    const baseUrl = await fake.start()
    fake.registerBot(FAKE_TOKEN, {
      id: 100001001,
      is_bot: true,
      first_name: 'Scout',
      username: 'scout_a8f29c_bot'
    })
    const stateStore = new TelegramStateStore(makeStatePath())
    const seenStates: TelegramPollState[] = []
    const poller = new TelegramPollerManager({
      stateStore,
      pollTimeoutSec: 1,
      baseBackoffMs: 10,
      allowWhenSwitchOff: true,
      onUpdate: async () => undefined,
      onStateChange: (_id, state) => seenStates.push(state)
    })

    const target = {
      telegramBotId: '100001001',
      botId: 'bot-scout',
      botToken: FAKE_TOKEN,
      botUsername: 'scout_a8f29c_bot',
      apiBaseUrl: baseUrl
    }
    fake.injectNextError(FAKE_TOKEN, 'getUpdates', {
      status: 409,
      errorCode: 409,
      description: 'Conflict: terminated by other getUpdates request'
    })
    poller.startBot(target)
    await vi.waitFor(() => {
      expect(poller.getState('100001001')).toBe('conflict')
    })
    expect(poller.getDiagnostics('100001001').apiErrors[0]?.kind).toBe('conflict')

    // Restarting directly with startBot (without stopBot) resumes polling.
    expect(poller.startBot(target)).toBe(true)
    fake.pushUpdate(FAKE_TOKEN, {
      message: {
        message_id: 30,
        chat: { id: 500001, type: 'private' },
        from: { id: 500001, is_bot: false, first_name: 'Maya' },
        date: FIXED_DATE_SEC,
        text: 'resumed'
      }
    })
    await vi.waitFor(() => {
      expect(poller.getState('100001001')).toBe('connected')
    })
    await poller.stopAll()

    fake.injectNextError(FAKE_TOKEN, 'getUpdates', {
      status: 401,
      errorCode: 401,
      description: 'Unauthorized'
    })
    poller.startBot(target)
    await vi.waitFor(() => {
      expect(poller.getState('100001001')).toBe('auth_error')
    })
    expect(seenStates).toContain('conflict')
    expect(seenStates).toContain('auth_error')
    await poller.stopAll()
  })
})
