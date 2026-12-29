import { RotateCcw, Trophy } from 'lucide-react'
import type { Session } from '../game/session'

export function GameOverView({
  session,
  solo,
  leave,
}: {
  session: Session
  solo?: boolean
  leave: () => void
}) {
  const { standings } = session.state.final!
  const winner = standings[0]
  return (
    <div className="match stack">
      <div className="panel yellow center stack">
        <Trophy size={48} />
        <h2>
          {standings.length === 1
            ? `${winner.correctCount} / ${winner.totalRounds} correct`
            : standings[1].score === winner.score
              ? 'It’s a tie!'
              : `${winner.name} wins!`}
        </h2>
        <h3>{winner.score.toLocaleString()} points</h3>
      </div>
      <div className="panel stack">
        {standings.map((p, i) => (
          <div key={p.peerId} className="person">
            <span className={`avatar ${p.avatarColor}`}>{i + 1}</span>
            <div>
              <strong>
                {p.name}
                {p.peerId === session.id ? ' (you)' : ''}
              </strong>
              <small>
                {p.correctCount}/{p.totalRounds} correct · Best streak{' '}
                {p.bestStreak}
                {p.fastestGuessMs !== null &&
                  ` · Fastest ${(p.fastestGuessMs / 1000).toFixed(1)}s`}
              </small>
            </div>
            <b>{p.score.toLocaleString()} pts</b>
          </div>
        ))}
      </div>
      {session.hosting ? (
        <div className="actions center">
          <button
            className="btn pink"
            disabled={!session.state.songCount}
            onClick={() => session.start()}
          >
            <RotateCcw />
            Play again
          </button>
          <button
            className="btn"
            onClick={solo ? leave : () => session.lobby()}
          >
            {solo ? 'Back home' : 'Back to lobby'}
          </button>
        </div>
      ) : (
        <p className="center">Waiting for host…</p>
      )}
    </div>
  )
}
