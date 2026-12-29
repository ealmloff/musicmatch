import { normalizeTrackKey } from '../services/itunes'
import type {
  ChoiceOption,
  FinalStanding,
  GameOverPayload,
  GameSettings,
  PlayerInfo,
  RoundPlayerResult,
  Track,
} from '../types'

const FALLBACK_DISTRACTORS: Array<{ title: string; artist: string }> = [
  { title: 'Blinding Lights', artist: 'The Weeknd' },
  { title: 'Levitating', artist: 'Dua Lipa' },
  { title: 'Bohemian Rhapsody', artist: 'Queen' },
  { title: 'HUMBLE.', artist: 'Kendrick Lamar' },
  { title: 'Dreams', artist: 'Fleetwood Mac' },
  { title: 'Get Lucky', artist: 'Daft Punk' },
  { title: 'Redbone', artist: 'Childish Gambino' },
  { title: 'Mr. Brightside', artist: 'The Killers' },
  { title: 'Smells Like Teen Spirit', artist: 'Nirvana' },
  { title: 'As It Was', artist: 'Harry Styles' },
]

export interface PlannedRound {
  roundIndex: number
  track: Track
  correctChoiceId: string
  options: ChoiceOption[]
  startOffsetSec: number
}

function shuffle<T>(items: readonly T[]): T[] {
  const arr = [...items]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

export function buildMatchRounds(
  allTracks: Track[],
  settings: GameSettings,
): PlannedRound[] {
  // Deduplicate tracks with valid preview URLs
  const seen = new Set<string>()
  const playable: Track[] = []
  for (const t of allTracks) {
    if (!t.previewUrl) continue
    const key = normalizeTrackKey(t.title, t.artist)
    if (seen.has(key)) continue
    seen.add(key)
    playable.push(t)
  }

  if (playable.length === 0) return []

  // Group by owner so every player's liked songs get fair representation
  const byOwner = new Map<string, Track[]>()
  for (const t of playable) {
    const owner = t.ownerPeerId ?? 'shared'
    const list = byOwner.get(owner) ?? []
    list.push(t)
    byOwner.set(owner, list)
  }

  const ownerQueues = shuffle(
    Array.from(byOwner.values()).map((list) => shuffle(list)),
  )

  const selected: Track[] = []
  const targetCount = Math.min(settings.totalRounds, playable.length)
  let ownerCursor = 0
  while (selected.length < targetCount && ownerQueues.some((q) => q.length > 0)) {
    const queue = ownerQueues[ownerCursor % ownerQueues.length]
    if (queue.length > 0) {
      selected.push(queue.shift()!)
    }
    ownerCursor += 1
  }

  return selected.map((track, roundIndex) => {
    const correctKey = normalizeTrackKey(track.title, track.artist)
    const correctChoiceId = `opt-${roundIndex}-correct`

    const distractorCandidates = shuffle(
      playable.filter(
        (candidate) =>
          normalizeTrackKey(candidate.title, candidate.artist) !== correctKey,
      ),
    )

    const distractors: Array<{ title: string; artist: string }> = []
    const usedKeys = new Set<string>([correctKey])

    for (const cand of distractorCandidates) {
      if (distractors.length >= 3) break
      const k = normalizeTrackKey(cand.title, cand.artist)
      if (usedKeys.has(k)) continue
      usedKeys.add(k)
      distractors.push({ title: cand.title, artist: cand.artist })
    }

    if (distractors.length < 3) {
      for (const fb of shuffle(FALLBACK_DISTRACTORS)) {
        if (distractors.length >= 3) break
        const k = normalizeTrackKey(fb.title, fb.artist)
        if (usedKeys.has(k)) continue
        usedKeys.add(k)
        distractors.push(fb)
      }
    }

    const options: ChoiceOption[] = shuffle([
      {
        id: correctChoiceId,
        title: track.title,
        artist: track.artist,
      },
      ...distractors.map((d, idx) => ({
        id: `opt-${roundIndex}-d${idx}`,
        title: d.title,
        artist: d.artist,
      })),
    ])

    // Pick a punchy start offset within a 30s preview (avoiding silent 0-3s intros)
    const maxStart = Math.max(4, Math.floor(28 - settings.snippetDurationSec))
    const minStart = Math.min(4, maxStart)
    const startOffsetSec =
      minStart + Math.floor(Math.random() * (maxStart - minStart + 1))

    return {
      roundIndex,
      track,
      correctChoiceId,
      options,
      startOffsetSec,
    }
  })
}

export function calculateRoundScore(params: {
  correct: boolean
  elapsedMs: number
  answerTimeSec: number
  previousStreak: number
}): { points: number; nextStreak: number } {
  if (!params.correct) {
    return { points: 0, nextStreak: 0 }
  }

  const maxMs = Math.max(1000, params.answerTimeSec * 1000)
  const clampedElapsed = Math.min(Math.max(0, params.elapsedMs), maxMs)
  const speedRatio = 1 - clampedElapsed / maxMs
  const basePoints = 500 + Math.round(500 * speedRatio)
  const nextStreak = params.previousStreak + 1
  const streakBonus = Math.min(nextStreak - 1, 5) * 100

  return {
    points: basePoints + streakBonus,
    nextStreak,
  }
}

export interface PlayerMatchStats {
  correctCount: number
  bestStreak: number
  fastestGuessMs: number | null
}

export function buildGameOverPayload(
  players: PlayerInfo[],
  scores: Record<string, number>,
  statsByPeer: Record<string, PlayerMatchStats>,
  totalRounds: number,
  ownerMissCounts: Record<string, { name: string; misses: number; total: number }>,
): GameOverPayload {
  const standings: FinalStanding[] = players
    .map((p) => {
      const s = statsByPeer[p.peerId] ?? {
        correctCount: 0,
        bestStreak: 0,
        fastestGuessMs: null,
      }
      return {
        peerId: p.peerId,
        name: p.name,
        avatarColor: p.avatarColor,
        score: scores[p.peerId] ?? 0,
        correctCount: s.correctCount,
        totalRounds,
        bestStreak: s.bestStreak,
        fastestGuessMs: s.fastestGuessMs,
      }
    })
    .sort((a, b) => b.score - a.score)

  let hardestOwnerName: string | null = null
  let highestMissRate = -1
  for (const entry of Object.values(ownerMissCounts)) {
    if (entry.total === 0) continue
    const rate = entry.misses / entry.total
    if (rate > highestMissRate) {
      highestMissRate = rate
      hardestOwnerName = entry.name
    }
  }

  return { standings, hardestOwnerName }
}

export function evaluateRoundAnswers(params: {
  players: PlayerInfo[]
  answers: Record<string, { choiceId: string; elapsedMs: number }>
  correctChoiceId: string
  answerTimeSec: number
  prevScores: Record<string, number>
  prevStreaks: Record<string, number>
}): {
  results: RoundPlayerResult[]
  nextScores: Record<string, number>
  nextStreaks: Record<string, number>
} {
  const nextScores: Record<string, number> = { ...params.prevScores }
  const nextStreaks: Record<string, number> = { ...params.prevStreaks }
  const results: RoundPlayerResult[] = []

  for (const player of params.players) {
    const ans = params.answers[player.peerId]
    const prevStreak = params.prevStreaks[player.peerId] ?? 0
    const prevScore = params.prevScores[player.peerId] ?? 0

    if (!ans) {
      nextStreaks[player.peerId] = 0
      nextScores[player.peerId] = prevScore
      results.push({
        peerId: player.peerId,
        name: player.name,
        choiceId: null,
        correct: false,
        pointsEarned: 0,
        elapsedMs: null,
        streak: 0,
      })
      continue
    }

    const correct = ans.choiceId === params.correctChoiceId
    const { points, nextStreak } = calculateRoundScore({
      correct,
      elapsedMs: ans.elapsedMs,
      answerTimeSec: params.answerTimeSec,
      previousStreak: prevStreak,
    })

    nextScores[player.peerId] = prevScore + points
    nextStreaks[player.peerId] = nextStreak
    results.push({
      peerId: player.peerId,
      name: player.name,
      choiceId: ans.choiceId,
      correct,
      pointsEarned: points,
      elapsedMs: ans.elapsedMs,
      streak: nextStreak,
    })
  }

  return { results, nextScores, nextStreaks }
}
