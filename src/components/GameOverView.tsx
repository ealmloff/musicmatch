import {
  Flame,
  Medal,
  RotateCcw,
  Sparkles,
  Trophy,
  Zap,
} from 'lucide-react'
import type { GameOverPayload } from '../types'

interface GameOverViewProps {
  payload: GameOverPayload
  selfId: string
  isHost: boolean
  onReturnToLobby: () => void
  onPlayAgain: () => void
}

export function GameOverView({
  payload,
  selfId,
  isHost,
  onReturnToLobby,
  onPlayAgain,
}: GameOverViewProps) {
  const winner = payload.standings[0]

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {/* Winner Hero */}
      <div className="rounded-3xl border border-amber-500/30 bg-gradient-to-b from-amber-500/15 via-zinc-900/90 to-zinc-900 p-8 text-center shadow-2xl">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-400">
          <Trophy className="h-9 w-9" />
        </div>
        <p className="mt-3 text-xs font-semibold uppercase tracking-[0.2em] text-amber-300">
          Match Complete
        </p>
        <h2 className="mt-1 text-3xl font-extrabold text-white">
          {winner ? `${winner.name} Wins!` : 'Great Match!'}
        </h2>
        {winner && (
          <p className="mt-1 text-sm text-zinc-300">
            {winner.score.toLocaleString()} pts • {winner.correctCount}/
            {winner.totalRounds} correct
          </p>
        )}

        {payload.hardestOwnerName && (
          <div className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-violet-500/30 bg-violet-500/10 px-3.5 py-1 text-xs text-violet-200">
            <Sparkles className="h-3.5 w-3.5 text-violet-400" />
            Hardest Liked Library to Guess:{' '}
            <strong className="text-white">{payload.hardestOwnerName}</strong>
          </div>
        )}
      </div>

      {/* Full Leaderboard */}
      <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/75 p-5">
        <h3 className="text-sm font-semibold text-zinc-200">
          Final Standings
        </h3>
        <div className="mt-3 space-y-2.5">
          {payload.standings.map((s, idx) => {
            const accuracy =
              s.totalRounds > 0
                ? Math.round((s.correctCount / s.totalRounds) * 100)
                : 0
            return (
              <div
                key={s.peerId}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${
                  idx === 0
                    ? 'border-amber-500/40 bg-amber-500/10'
                    : 'border-zinc-800 bg-zinc-950/60'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-7 w-7 items-center justify-center font-mono text-sm font-bold text-zinc-400">
                    {idx === 0 ? (
                      <Medal className="h-5 w-5 text-amber-400" />
                    ) : (
                      `#${idx + 1}`
                    )}
                  </div>
                  <div
                    className="flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold text-white"
                    style={{ backgroundColor: s.avatarColor }}
                  >
                    {s.name.slice(0, 1).toUpperCase()}
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-white">
                      {s.name}
                      {s.peerId === selfId && (
                        <span className="ml-1.5 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                          YOU
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-3 text-[11px] text-zinc-400">
                      <span>
                        {s.correctCount}/{s.totalRounds} ({accuracy}%)
                      </span>
                      {s.bestStreak >= 2 && (
                        <span className="inline-flex items-center gap-0.5 text-amber-400">
                          <Flame className="h-3 w-3 fill-current" />
                          Best streak {s.bestStreak}
                        </span>
                      )}
                      {s.fastestGuessMs !== null && (
                        <span className="inline-flex items-center gap-0.5 text-emerald-400">
                          <Zap className="h-3 w-3" />
                          Fastest {(s.fastestGuessMs / 1000).toFixed(1)}s
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="font-mono text-lg font-bold text-white">
                  {s.score.toLocaleString()}{' '}
                  <span className="text-xs font-normal text-zinc-400">pts</span>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center justify-center gap-3">
        {isHost ? (
          <>
            <button
              type="button"
              onClick={onPlayAgain}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 px-6 py-3 text-sm font-bold text-white shadow-lg shadow-violet-600/25 hover:from-violet-500 hover:to-fuchsia-500"
            >
              <RotateCcw className="h-4 w-4" />
              Play Again
            </button>
            <button
              type="button"
              onClick={onReturnToLobby}
              className="rounded-xl border border-zinc-700 bg-zinc-800 px-5 py-3 text-sm font-semibold text-zinc-200 hover:bg-zinc-700"
            >
              Back to Lobby
            </button>
          </>
        ) : (
          <p className="text-xs text-zinc-400">
            Waiting for the Host to start another match or return to lobby...
          </p>
        )}
      </div>
    </div>
  )
}
