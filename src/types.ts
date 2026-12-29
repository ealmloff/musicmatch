export type MusicProvider = 'spotify' | 'apple' | 'itunes'

export interface Track {
  id: string
  title: string
  artist: string
  album: string
  artworkUrl: string
  previewUrl: string
  provider: MusicProvider
  externalUrl?: string
  ownerPeerId?: string
  ownerName?: string
}

export interface PlayerInfo {
  peerId: string
  name: string
  avatarColor: string
  providers: MusicProvider[]
  trackCount: number
  isHost: boolean
  ready: boolean
  score: number
  streak: number
  connected: boolean
}

export interface GameSettings {
  totalRounds: number
  snippetDurationSec: number
  answerTimeSec: number
}

export interface ChoiceOption {
  id: string
  title: string
  artist: string
}

export interface ActiveRoundPayload {
  roundIndex: number
  totalRounds: number
  snippetUrl: string
  startOffsetSec: number
  snippetDurationSec: number
  answerTimeSec: number
  options: ChoiceOption[]
  startedAt: number
}

export interface RoundPlayerResult {
  peerId: string
  name: string
  choiceId: string | null
  correct: boolean
  pointsEarned: number
  elapsedMs: number | null
  streak: number
}

export interface RoundRevealPayload {
  roundIndex: number
  correctChoiceId: string
  track: Track
  results: RoundPlayerResult[]
  scores: Record<string, number>
  streaks: Record<string, number>
}

export interface FinalStanding {
  peerId: string
  name: string
  avatarColor: string
  score: number
  correctCount: number
  totalRounds: number
  bestStreak: number
  fastestGuessMs: number | null
}

export interface GameOverPayload {
  standings: FinalStanding[]
  hardestOwnerName: string | null
}

export type TransportMode = 'auto' | 'manual'

export type Screen = 'home' | 'lobby' | 'round' | 'gameover'
