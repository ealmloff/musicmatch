import { describe, expect, it } from 'vitest'
import type { PlayerInfo, Track } from '../types'
import {
  buildMatchRounds,
  calculateRoundScore,
  evaluateRoundAnswers,
} from './gameEngine'

function makeTrack(
  id: string,
  title: string,
  artist: string,
  ownerPeerId: string,
): Track {
  return {
    id,
    title,
    artist,
    album: 'Test Album',
    artworkUrl: 'https://example.com/art.jpg',
    previewUrl: `https://example.com/${id}.m4a`,
    provider: 'spotify',
    ownerPeerId,
    ownerName: ownerPeerId,
  }
}

describe('gameEngine', () => {
  it('generates balanced multiple-choice rounds with 4 unique options each', () => {
    const tracks: Track[] = [
      makeTrack('1', 'Song A', 'Artist 1', 'p1'),
      makeTrack('2', 'Song B', 'Artist 2', 'p1'),
      makeTrack('3', 'Song C', 'Artist 3', 'p2'),
      makeTrack('4', 'Song D', 'Artist 4', 'p2'),
      makeTrack('5', 'Song E', 'Artist 5', 'p2'),
    ]

    const rounds = buildMatchRounds(tracks, {
      totalRounds: 4,
      snippetDurationSec: 5,
      answerTimeSec: 15,
    })

    expect(rounds).toHaveLength(4)
    const owners = new Set(rounds.map((r) => r.track.ownerPeerId))
    expect(owners.has('p1')).toBe(true)
    expect(owners.has('p2')).toBe(true)

    for (const r of rounds) {
      expect(r.options).toHaveLength(4)
      expect(r.options.some((o) => o.id === r.correctChoiceId)).toBe(true)
      const titles = new Set(r.options.map((o) => `${o.title}::${o.artist}`))
      expect(titles.size).toBe(4)
      expect(r.startOffsetSec).toBeGreaterThanOrEqual(4)
      expect(r.startOffsetSec).toBeLessThanOrEqual(23)
    }
  })

  it('fills fallback distractors when pool has fewer than 4 songs', () => {
    const tracks = [makeTrack('1', 'Unique Track', 'Unique Artist', 'p1')]
    const rounds = buildMatchRounds(tracks, {
      totalRounds: 5,
      snippetDurationSec: 5,
      answerTimeSec: 15,
    })
    expect(rounds).toHaveLength(1)
    expect(rounds[0].options).toHaveLength(4)
  })

  it('awards speed-based points plus streak bonus', () => {
    const fast = calculateRoundScore({
      correct: true,
      elapsedMs: 1000,
      answerTimeSec: 15,
      previousStreak: 0,
    })
    const slow = calculateRoundScore({
      correct: true,
      elapsedMs: 14000,
      answerTimeSec: 15,
      previousStreak: 0,
    })
    expect(fast.points).toBeGreaterThan(slow.points)
    expect(fast.nextStreak).toBe(1)

    const withStreak = calculateRoundScore({
      correct: true,
      elapsedMs: 1000,
      answerTimeSec: 15,
      previousStreak: 3,
    })
    expect(withStreak.points).toBe(fast.points + 300)
    expect(withStreak.nextStreak).toBe(4)

    const wrong = calculateRoundScore({
      correct: false,
      elapsedMs: 500,
      answerTimeSec: 15,
      previousStreak: 4,
    })
    expect(wrong).toEqual({ points: 0, nextStreak: 0 })
  })

  it('evaluates round answers across multiple peers', () => {
    const players: PlayerInfo[] = [
      {
        peerId: 'p1',
        name: 'Alice',
        avatarColor: '#10b981',
        providers: ['spotify'],
        trackCount: 10,
        isHost: true,
        ready: true,
        score: 0,
        streak: 0,
        connected: true,
      },
      {
        peerId: 'p2',
        name: 'Bob',
        avatarColor: '#8b5cf6',
        providers: ['apple'],
        trackCount: 10,
        isHost: false,
        ready: true,
        score: 0,
        streak: 0,
        connected: true,
      },
    ]

    const { results, nextScores, nextStreaks } = evaluateRoundAnswers({
      players,
      answers: {
        p1: { choiceId: 'correct', elapsedMs: 2000 },
        p2: { choiceId: 'wrong', elapsedMs: 1500 },
      },
      correctChoiceId: 'correct',
      answerTimeSec: 15,
      prevScores: { p1: 500, p2: 500 },
      prevStreaks: { p1: 1, p2: 2 },
    })

    expect(results.find((r) => r.peerId === 'p1')?.correct).toBe(true)
    expect(results.find((r) => r.peerId === 'p2')?.correct).toBe(false)
    expect(nextScores.p1).toBeGreaterThan(1000)
    expect(nextScores.p2).toBe(500)
    expect(nextStreaks.p1).toBe(2)
    expect(nextStreaks.p2).toBe(0)
  })
})
