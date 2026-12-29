import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Flame,
  Headphones,
  Play,
  RotateCcw,
  Volume2,
  XCircle,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSnippetPlayer } from '../hooks/useSnippetPlayer'
import type {
  ActiveRoundPayload,
  PlayerInfo,
  RoundRevealPayload,
} from '../types'
import { ProviderBadge } from './ProviderBadge'

const CHOICE_LETTERS = ['A', 'B', 'C', 'D'] as const

interface RoundViewProps {
  round: ActiveRoundPayload
  reveal: RoundRevealPayload | null
  players: PlayerInfo[]
  selfId: string
  isHost: boolean
  answeredPeerIds: string[]
  selectedChoiceId: string | null
  onSelectChoice: (choiceId: string) => void
  onNextRound: () => void
}

export function RoundView({
  round,
  reveal,
  players,
  selfId,
  isHost,
  answeredPeerIds,
  selectedChoiceId,
  onSelectChoice,
  onNextRound,
}: RoundViewProps) {
  const [remainingMs, setRemainingMs] = useState(round.answerTimeSec * 1000)

  const player = useSnippetPlayer({
    url: round.snippetUrl,
    startOffsetSec: round.startOffsetSec,
    durationSec: round.snippetDurationSec,
    autoPlayKey: `${round.roundIndex}-${round.startedAt}`,
  })

  // Countdown timer
  useEffect(() => {
    if (reveal) return
    const deadline = round.startedAt + round.answerTimeSec * 1000
    const tick = () => {
      setRemainingMs(Math.max(0, deadline - Date.now()))
    }
    const id = window.setInterval(tick, 100)
    return () => window.clearInterval(id)
  }, [round, reveal])

  // Keyboard shortcuts 1-4 to pick A-D
  useEffect(() => {
    if (reveal || selectedChoiceId) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return
      }
      const idx = ['1', '2', '3', '4'].indexOf(e.key)
      if (idx !== -1 && round.options[idx]) {
        onSelectChoice(round.options[idx].id)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [reveal, selectedChoiceId, round.options, onSelectChoice])

  const timerRatio = Math.min(
    1,
    Math.max(0, remainingMs / (round.answerTimeSec * 1000)),
  )
  const remainingSec = Math.ceil(remainingMs / 1000)
  const isLastRound = round.roundIndex + 1 >= round.totalRounds

  const sortedPlayers = [...players].sort((a, b) => b.score - a.score)

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* Top Progress + Timer Bar */}
      <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/75 p-4 backdrop-blur">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="rounded-lg bg-violet-500/20 px-2.5 py-1 text-xs font-bold text-violet-300">
              ROUND {round.roundIndex + 1} / {round.totalRounds}
            </span>
            <span className="text-xs text-zinc-400">
              {round.snippetDurationSec}s snippet • Multiple Choice
            </span>
          </div>

          <div className="flex items-center gap-2 font-mono text-sm font-bold">
            <Clock
              className={`h-4 w-4 ${
                remainingSec <= 4 && !reveal
                  ? 'animate-pulse text-red-400'
                  : 'text-zinc-400'
              }`}
            />
            <span
              className={
                remainingSec <= 4 && !reveal ? 'text-red-400' : 'text-zinc-100'
              }
            >
              {reveal ? 'REVEAL' : `${remainingSec}s`}
            </span>
          </div>
        </div>

        {/* Countdown bar */}
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
          <div
            className={`h-full rounded-full transition-all duration-100 ${
              remainingSec <= 4 ? 'bg-red-500' : 'bg-gradient-to-r from-violet-500 to-fuchsia-500'
            }`}
            style={{ width: `${reveal ? 0 : timerRatio * 100}%` }}
          />
        </div>

        {/* Live Peer Scoreboard Strip */}
        <div className="mt-3 flex flex-wrap gap-2">
          {sortedPlayers.map((p) => {
            const lockedIn = answeredPeerIds.includes(p.peerId)
            const result = reveal?.results.find((r) => r.peerId === p.peerId)
            return (
              <div
                key={p.peerId}
                className={`flex items-center gap-2 rounded-full border px-3 py-1 text-xs transition ${
                  result
                    ? result.correct
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                      : 'border-red-500/30 bg-red-500/10 text-red-300'
                    : lockedIn
                      ? 'border-violet-500/40 bg-violet-500/15 text-violet-200'
                      : 'border-zinc-800 bg-zinc-950/60 text-zinc-300'
                }`}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: p.avatarColor }}
                />
                <span className="font-medium">
                  {p.name}
                  {p.peerId === selfId ? ' (You)' : ''}
                </span>
                <span className="font-mono font-bold text-white">
                  {p.score}
                </span>
                {p.streak >= 2 && (
                  <span className="inline-flex items-center gap-0.5 text-amber-400">
                    <Flame className="h-3 w-3 fill-current" />
                    {p.streak}
                  </span>
                )}
                {!reveal && lockedIn && (
                  <CheckCircle2 className="h-3.5 w-3.5 text-violet-400" />
                )}
                {result && result.pointsEarned > 0 && (
                  <span className="font-mono text-[11px] font-bold text-emerald-300">
                    +{result.pointsEarned}
                  </span>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Center Audio Snippet / Reveal Card */}
      <div className="relative overflow-hidden rounded-2xl border border-zinc-800/80 bg-gradient-to-br from-zinc-900 via-zinc-900/90 to-violet-950/30 p-6">
        {!reveal ? (
          <div className="flex flex-col items-center text-center">
            <div className="relative flex h-24 w-24 items-center justify-center">
              {player.isPlaying && (
                <span className="animate-pulse-ring absolute inset-0 rounded-full border-2 border-violet-500/60" />
              )}
              <div className="flex h-20 w-20 items-center justify-center rounded-full border border-violet-500/30 bg-violet-500/15 shadow-lg shadow-violet-500/10">
                <Headphones className="h-9 w-9 text-violet-300" />
              </div>
            </div>

            {/* Animated Equalizer Bars */}
            <div className="mt-5 flex h-10 items-end justify-center gap-1.5">
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((bar) => (
                <span
                  key={bar}
                  className={`w-1.5 rounded-full bg-gradient-to-t from-violet-600 to-fuchsia-400 transition-all ${
                    player.isPlaying ? 'animate-eq-bar h-9' : 'h-2 opacity-40'
                  }`}
                  style={
                    player.isPlaying
                      ? {
                          animationDelay: `${(bar * 73) % 500}ms`,
                          animationDuration: `${520 + (bar % 4) * 140}ms`,
                        }
                      : undefined
                  }
                />
              ))}
            </div>

            {/* Snippet progress bar */}
            <div className="mt-4 h-1.5 w-full max-w-sm overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full rounded-full bg-violet-400 transition-all duration-75"
                style={{ width: `${player.progress * 100}%` }}
              />
            </div>

            {/* Controls */}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
              {player.autoplayBlocked ? (
                <button
                  type="button"
                  onClick={player.playSnippet}
                  className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-bold text-white shadow-lg shadow-violet-600/30 hover:bg-violet-500"
                >
                  <Play className="h-4 w-4 fill-current" />
                  Tap to Play Snippet
                </button>
              ) : (
                <button
                  type="button"
                  onClick={player.playSnippet}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800/80 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:border-violet-500/50 hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Replay Snippet
                </button>
              )}

              <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-1.5">
                <Volume2 className="h-3.5 w-3.5 text-zinc-400" />
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={player.volume}
                  onChange={(e) => player.setVolume(Number(e.target.value))}
                  aria-label="Volume"
                  className="h-1 w-20 accent-violet-500"
                />
              </div>
            </div>

            {player.error && (
              <p className="mt-2 text-xs text-red-400">{player.error}</p>
            )}
          </div>
        ) : (
          /* Round Reveal Banner */
          <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
            {reveal.track.artworkUrl ? (
              <img
                src={reveal.track.artworkUrl}
                alt={reveal.track.title}
                className="h-28 w-28 shrink-0 rounded-xl border border-zinc-700 object-cover shadow-xl"
              />
            ) : (
              <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-xl bg-zinc-800">
                <Headphones className="h-10 w-10 text-zinc-500" />
              </div>
            )}

            <div className="min-w-0 flex-1 text-center sm:text-left">
              <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                <span className="rounded-full border border-violet-500/30 bg-violet-500/15 px-2.5 py-0.5 text-xs font-medium text-violet-200">
                  From {reveal.track.ownerName ?? 'Shared'}&apos;s Liked Songs
                </span>
                <ProviderBadge provider={reveal.track.provider} compact />
              </div>
              <h3 className="mt-2 truncate text-xl font-bold text-white">
                {reveal.track.title}
              </h3>
              <p className="truncate text-sm text-zinc-300">
                {reveal.track.artist}
                {reveal.track.album ? ` • ${reveal.track.album}` : ''}
              </p>

              <div className="mt-3 flex flex-wrap items-center justify-center gap-2.5 sm:justify-start">
                <button
                  type="button"
                  onClick={player.playFullPreview}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  Play Full 30s Preview
                </button>

                {isHost ? (
                  <button
                    type="button"
                    onClick={() => {
                      player.stop()
                      onNextRound()
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-600 px-4 py-1.5 text-xs font-bold text-white hover:from-violet-500 hover:to-fuchsia-500"
                  >
                    {isLastRound ? 'View Final Podium' : 'Next Round'}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <span className="text-xs text-zinc-400">
                    Waiting for Host to advance...
                  </span>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 4 Multiple-Choice Option Cards */}
      <div className="grid gap-3 sm:grid-cols-2">
        {round.options.map((opt, idx) => {
          const isSelected = selectedChoiceId === opt.id
          const isCorrect = reveal?.correctChoiceId === opt.id
          const isWrongSelection = Boolean(reveal && isSelected && !isCorrect)

          let cardStyle =
            'border-zinc-800 bg-zinc-900/80 hover:border-violet-500/60 hover:bg-zinc-800/80'
          if (reveal) {
            if (isCorrect) {
              cardStyle =
                'border-emerald-500 bg-emerald-950/40 ring-1 ring-emerald-500/40'
            } else if (isWrongSelection) {
              cardStyle = 'border-red-500/80 bg-red-950/35'
            } else {
              cardStyle = 'border-zinc-800/60 bg-zinc-900/40 opacity-55'
            }
          } else if (isSelected) {
            cardStyle =
              'border-violet-500 bg-violet-950/40 ring-1 ring-violet-500/50'
          }

          return (
            <button
              key={opt.id}
              type="button"
              disabled={Boolean(reveal || selectedChoiceId)}
              onClick={() => onSelectChoice(opt.id)}
              className={`group flex items-center gap-3.5 rounded-2xl border p-4 text-left transition ${cardStyle}`}
            >
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-mono text-sm font-bold ${
                  reveal && isCorrect
                    ? 'bg-emerald-500 text-zinc-950'
                    : isWrongSelection
                      ? 'bg-red-500 text-white'
                      : isSelected
                        ? 'bg-violet-500 text-white'
                        : 'bg-zinc-800 text-zinc-300 group-hover:bg-violet-500/20 group-hover:text-violet-200'
                }`}
              >
                {CHOICE_LETTERS[idx]}
              </div>

              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-zinc-100">
                  {opt.title}
                </div>
                <div className="truncate text-xs text-zinc-400">
                  {opt.artist}
                </div>
              </div>

              {reveal && isCorrect && (
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
              )}
              {isWrongSelection && (
                <XCircle className="h-5 w-5 shrink-0 text-red-400" />
              )}
              {!reveal && !selectedChoiceId && (
                <span className="hidden rounded border border-zinc-700/80 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500 sm:inline">
                  {idx + 1}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {selectedChoiceId && !reveal && (
        <p className="text-center text-xs text-violet-300">
          Answer locked in! Waiting for other players...
        </p>
      )}
    </div>
  )
}
