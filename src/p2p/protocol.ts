import type {
  ActiveRoundPayload,
  GameOverPayload,
  GameSettings,
  PlayerInfo,
  RoundRevealPayload,
  Track,
} from '../types'

export interface Snapshot {
  version: number
  players: PlayerInfo[]
  settings: GameSettings
  round: ActiveRoundPayload | null
  answered: string[]
  reveal: RoundRevealPayload | null
  final: GameOverPayload | null
  songCount: number
}

export type P2PMessage =
  | {
      type: 'sync'
      version: number
      name: string
      revision: number
      parts: number
    }
  | { type: 'songs'; revision: number; index: number; tracks: Track[] }
  | { type: 'answer'; round: string; choice: string }
  | { type: 'state'; state: Snapshot; sentAt: number; revision: number }
  | { type: 'pong'; revision: number }
  | { type: 'busy' | 'leave' }

export interface PeerTransport {
  readonly selfId: string
  readonly mode: 'auto' | 'manual'
  send: (msg: P2PMessage, targetPeerId?: string) => void
  onMessage: (
    handler: (msg: P2PMessage, fromPeerId: string) => void,
  ) => () => void
  onPeerJoin: (handler: (peerId: string) => void) => () => void
  onPeerLeave: (handler: (peerId: string) => void) => () => void
  onError: (handler: (message: string) => void) => () => void
  route?: (id: string) => 'direct' | 'relay'
  online?: () => boolean
  retry?: () => void
  destroy: () => void
}

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export function generateRoomCode(): string {
  return Array.from(
    crypto.getRandomValues(new Uint8Array(12)),
    (b) => alphabet[b % alphabet.length],
  ).join('')
}

export function parseInvite(input: string) {
  const params = new URLSearchParams(input.split('#').at(-1))
  const code = (params.get('room') ?? input).toUpperCase().replace(/[\s-]/g, '')
  const host = params.get('host') ?? ''
  if (code.length !== 12 || [...code].some((c) => !alphabet.includes(c)))
    return null
  if (host && !/^[a-f0-9]{64}$/.test(host)) return null
  return { code, host }
}

export function generateLocalPeerId(): string {
  return crypto.randomUUID().replaceAll('-', '')
}
