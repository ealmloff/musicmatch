import type {
  ActiveRoundPayload,
  GameOverPayload,
  GameSettings,
  MusicProvider,
  RoundRevealPayload,
  Track,
} from '../types'

export type P2PMessage =
  | {
      type: 'HELLO'
      peerId: string
      name: string
      avatarColor: string
      providers: MusicProvider[]
      trackCount: number
      isHost: boolean
      ready: boolean
      needsReply?: boolean
    }
  | {
      type: 'TRACK_POOL'
      peerId: string
      ownerName: string
      tracks: Track[]
    }
  | {
      type: 'SETTINGS_UPDATE'
      settings: GameSettings
    }
  | {
      type: 'GAME_START'
      totalRounds: number
    }
  | {
      type: 'ROUND_START'
      payload: ActiveRoundPayload
    }
  | {
      type: 'ANSWER_SUBMIT'
      roundIndex: number
      peerId: string
      choiceId: string
      elapsedMs: number
    }
  | {
      type: 'ANSWER_ACK'
      roundIndex: number
      answeredPeerIds: string[]
    }
  | {
      type: 'ROUND_REVEAL'
      payload: RoundRevealPayload
    }
  | {
      type: 'GAME_OVER'
      payload: GameOverPayload
    }
  | {
      type: 'RETURN_TO_LOBBY'
    }

export interface RelayHealth {
  open: number
  total: number
}

export interface PeerTransport {
  readonly selfId: string
  readonly mode: 'auto' | 'manual'
  send: (msg: P2PMessage, targetPeerId?: string) => void
  onMessage: (handler: (msg: P2PMessage, fromPeerId: string) => void) => () => void
  onPeerJoin: (handler: (peerId: string) => void) => () => void
  onPeerLeave: (handler: (peerId: string) => void) => () => void
  onError: (handler: (message: string) => void) => () => void
  getRelayHealth?: () => RelayHealth
  ping?: (peerId: string) => Promise<number | null>
  destroy: () => void
}

export function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = new Uint8Array(6)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('')
}

export function generateLocalPeerId(): string {
  const bytes = new Uint8Array(8)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}
