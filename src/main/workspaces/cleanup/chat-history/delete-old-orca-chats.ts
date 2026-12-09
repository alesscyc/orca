import type { OldOrcaChatsDeletion } from '../../../../shared/workspace-cleanup/old-orca-chats'
import type { RuntimeStore } from '../../../runtime/construction/runtime-store-contract'
import { profileStateWriterFailureOutcome } from '../../../persistence/profile-state/writer/profile-state-writer-errors'
import { agentSessionRecordLastUsedAt } from '../../../runtime/agent-session/records/agent-session-record-forget'
import { reportDeletedChatsSweep } from '../../../telemetry/deleted-chats-telemetry'
import { listHostNativeChats } from './deleted-workspace-native-chats'
import type {
  ChatHistorySweepOptions,
  ChatHistorySweepParts
} from './deleted-workspace-chat-history'

export type OldOrcaChatSelection = ReadonlyMap<string, { bytes: number; lastUsedAt: number }>

export async function deleteOldOrcaChats(
  store: RuntimeStore,
  signal: AbortSignal,
  selected: OldOrcaChatSelection,
  replyBy: number,
  turnOn: () => Promise<void>,
  runSweep: (
    ids: ReadonlySet<string>,
    options: ChatHistorySweepOptions
  ) => Promise<ChatHistorySweepParts>,
  budgetMs: number
): Promise<OldOrcaChatsDeletion> {
  if (signal.aborted || Date.now() >= replyBy) {
    return { status: 'failed' }
  }
  try {
    await turnOn()
  } catch (error) {
    return {
      status:
        profileStateWriterFailureOutcome(error) === 'indeterminate' ? 'setting-unknown' : 'failed'
    }
  }
  const remaining = listHostNativeChats().filter(
    (chat) => selected.get(chat.sessionId)?.lastUsedAt === agentSessionRecordLastUsedAt(chat)
  )
  const ids = new Set(remaining.map((chat) => chat.sessionId))
  if (ids.size === 0) {
    return { status: 'done', deleted: 0, bytes: 0, left: selected.size }
  }

  const started = performance.now()
  const pending = new Set<string>()
  let deleted = 0
  let bytes = 0
  let swept: Awaited<ReturnType<typeof runSweep>> | undefined
  try {
    swept = await runSweep(ids, {
      budgetEndsAt: started + budgetMs,
      orcaChatDeletion: {
        started: (sessionId) => pending.add(sessionId),
        settled: (sessionId, committed) => {
          pending.delete(sessionId)
          if (committed) {
            deleted += 1
            bytes += selected.get(sessionId)?.bytes ?? 0
          }
        }
      }
    })
  } catch (error) {
    console.warn('[workspace-cleanup] Deleting old Orca chats stopped', error)
  }
  const empty = { deleted: 0, failed: 0, freedBytes: 0 }
  reportDeletedChatsSweep({
    trigger: 'settings',
    orcaChatsOn: true,
    transcriptsOn: store.getSettings().deleteAgentTranscriptsWithWorkspace === true,
    orcaChats: { ...(swept?.orcaChats ?? empty), deleted },
    transcripts: swept?.transcripts ?? empty,
    elapsedMs: performance.now() - started
  })
  if (pending.size > 0) {
    return { status: 'still-deleting' }
  }
  const left = selected.size - deleted
  return swept?.notScanned
    ? { status: 'not-checked', left }
    : { status: 'done', deleted, bytes, left }
}
