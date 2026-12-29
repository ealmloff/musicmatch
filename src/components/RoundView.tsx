import {
  ArrowRight,
  Check,
  Clock,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Session } from '../game/session'
import { useSnippetPlayer } from '../hooks/useSnippetPlayer'

export function RoundView({ session }: { session: Session }) {
  const { state, localStart, selected } = session.get()
  const { players, reveal, answered } = state
  const round = state.round!
  const end = localStart + round.answerTimeSec * 1000
  const [remaining, setRemaining] = useState(() =>
    Math.max(0, end - Date.now()),
  )
  const player = useSnippetPlayer({
    url: round.snippetUrl,
    startOffsetSec: round.startOffsetSec,
    durationSec: round.snippetDurationSec,
    autoPlayKey: reveal ? null : round.options[0].id,
  })
  const locked = !!(
    reveal ||
    selected ||
    !remaining ||
    answered.includes(session.id)
  )
  const result = reveal?.results.find((r) => r.peerId === session.id)
  useEffect(() => {
    if (reveal) return
    const id = setInterval(
      () => setRemaining(Math.max(0, end - Date.now())),
      100,
    )
    return () => clearInterval(id)
  }, [end, reveal])
  useEffect(() => {
    if (locked) return
    const select = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        document.querySelector('dialog[open]')
      )
        return
      const opt = round.options[Number(e.key) - 1]
      if (opt) session.choose(opt.id)
    }
    window.addEventListener('keydown', select)
    return () => window.removeEventListener('keydown', select)
  }, [locked, session, round])
  return (
    <div className="match stack">
      <div className="row">
        <h2>
          Round {round.roundIndex + 1} / {round.totalRounds}
        </h2>
        {!reveal ? (
          <h3>
            <Clock /> {Math.ceil(remaining / 1000)}s
          </h3>
        ) : (
          <h3>
            {result?.correct
              ? `+${result.pointsEarned} pts`
              : result?.choiceId
                ? 'Not quite!'
                : 'Time’s up!'}
          </h3>
        )}
      </div>
      {!reveal && (
        <div className="meter">
          <div style={{ width: `${remaining / round.answerTimeSec / 10}%` }} />
        </div>
      )}
      <section className={`panel row audio ${reveal ? 'yellow' : 'blue'}`}>
        {reveal ? (
          <>
            {reveal.track.artworkUrl && (
              <img alt="" src={reveal.track.artworkUrl} />
            )}
            <div className="song">
              <p>From {reveal.track.ownerName}’s mix</p>
              <h3>{reveal.track.title}</h3>
              <p>{reveal.track.artist}</p>
              <button
                className="link"
                onClick={
                  player.isPlaying ? player.stop : player.playFullPreview
                }
              >
                {player.isPlaying ? <Pause /> : <Play />}Preview
              </button>
            </div>
            {session.hosting ? (
              <button className="btn small" onClick={() => session.next()}>
                {round.roundIndex + 1 === round.totalRounds
                  ? 'See results'
                  : 'Next round'}
                <ArrowRight />
              </button>
            ) : (
              <strong>Waiting for host</strong>
            )}
          </>
        ) : (
          <>
            <button className="btn small" onClick={player.playSnippet}>
              {player.autoplayBlocked || player.error ? (
                <>
                  <Play />
                  Play clip
                </>
              ) : (
                <>
                  <RotateCcw />
                  Replay
                </>
              )}
            </button>
            <div
              className="wave"
              aria-label={`${round.snippetDurationSec} second clip`}
            >
              {Array.from({ length: 48 }, (_, i) => (
                <i
                  key={i}
                  style={{
                    height: `${15 + Math.abs(Math.sin(i * 5) * Math.cos(i * 0.8)) * 85}%`,
                    opacity: i / 48 > player.progress ? 0.32 : 1,
                  }}
                />
              ))}
            </div>
            <label className="actions">
              <Volume2 />
              <input
                type="range"
                aria-label="Volume"
                min={0}
                max={1}
                step={0.05}
                value={player.volume}
                onChange={(e) => player.setVolume(+e.target.value)}
              />
            </label>
          </>
        )}
      </section>
      {player.error && <p role="alert">{player.error}</p>}
      <div className="answers">
        {round.options.map((opt, i) => {
          const chosen = (result?.choiceId ?? selected) === opt.id
          const correct = reveal?.correctChoiceId === opt.id
          return (
            <button
              key={opt.id}
              className={`btn answer ${correct ? 'green' : chosen ? 'pink' : ''}`}
              disabled={locked}
              onClick={() => session.choose(opt.id)}
            >
              <span>{i + 1}</span>
              <div>
                <strong>{opt.title}</strong>
                <small>{opt.artist}</small>
              </div>
              {correct ? (
                <Check aria-label="Correct" />
              ) : chosen && reveal ? (
                <X aria-label="Incorrect" />
              ) : null}
            </button>
          )
        })}
      </div>
      <p className="center" role="status">
        {reveal
          ? `${reveal.results.filter((r) => r.correct).length} of ${players.length} guessed it!`
          : locked
            ? answered.includes(session.id)
              ? 'Answer locked in'
              : remaining
                ? 'Sending answer…'
                : 'Waiting for results…'
            : 'Pick a song or press 1–4'}
      </p>
      <div className="scores">
        {[...players]
          .sort((a, b) => b.score - a.score)
          .map((p) => (
            <span key={p.peerId}>
              {p.name}
              {p.peerId === session.id ? ' (you)' : ''} <b>{p.score}</b>
              {!p.connected ? (
                ' · Offline'
              ) : !reveal && answered.includes(p.peerId) ? (
                <Check />
              ) : null}
            </span>
          ))}
      </div>
    </div>
  )
}
