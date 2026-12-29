import {
  Check,
  Copy,
  Crown,
  Link2,
  Play,
  QrCode,
  Share2,
  SlidersHorizontal,
  Users,
} from 'lucide-react'
import { useState } from 'react'
import type { Session } from '../game/session'
import type { Track } from '../types'
import { Dialog } from './Dialog'
import { MusicLibraryPanel } from './MusicLibraryPanel'

function Invite({ code, url }: { code: string; url: string }) {
  const [copied, setCopied] = useState('')
  const [qr, setQR] = useState('')
  const [fallback, setFallback] = useState('')
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(text)
      setTimeout(() => setCopied(''), 2000)
    } catch {
      setFallback(text)
    }
  }
  const formatted = code.match(/.{4}/g)?.join(' ')
  return (
    <section className="panel row invite yellow">
      <div>
        <strong>Room code</strong>
        <button
          aria-label={`Copy code ${formatted}`}
          onClick={() => copy(code)}
        >
          {formatted}
          {copied === code ? <Check /> : <Copy />}
        </button>
      </div>
      <div className="actions">
        <button className="btn small" onClick={() => copy(url)}>
          <Link2 />
          {copied === url ? 'Copied!' : 'Copy invite'}
        </button>
        <button
          aria-label="Show QR code"
          className="btn small"
          onClick={async () => {
            try {
              const QR = await import('qrcode')
              setQR(await QR.toDataURL(url, { width: 320 }))
            } catch {
              setFallback(url)
            }
          }}
        >
          <QrCode />
        </button>
        {typeof navigator.share === 'function' && (
          <button
            aria-label="Share invite"
            className="btn small"
            onClick={() =>
              navigator
                .share({ url, title: 'Join my SongClash room' })
                .catch(() => {})
            }
          >
            <Share2 />
          </button>
        )}
      </div>
      {qr && (
        <Dialog title="Scan to join" close={() => setQR('')}>
          <img alt="Room invite" src={qr} className="mx-auto" />
        </Dialog>
      )}
      {fallback && (
        <Dialog title="Copy invite" close={() => setFallback('')}>
          <input readOnly value={fallback} onFocus={(e) => e.target.select()} />
        </Dialog>
      )}
    </section>
  )
}

const settingsOptions = [
  ['totalRounds', 'Rounds', [3, 5, 8, 10, 15, 20]],
  ['snippetDurationSec', 'Clip length', [3, 5, 8, 10, 15]],
  ['answerTimeSec', 'Time to guess', [10, 15, 20, 30]],
] as const

export function LobbyView({
  session,
  code,
  url,
  tracks,
  share,
}: {
  session: Session
  code: string
  url: string
  tracks: Track[]
  share: (tracks: Track[]) => void
}) {
  const { settings, players, songCount } = session.state
  const ready = players.every((p) => p.ready)
  return (
    <>
      {code && <Invite code={code} url={url} />}
      <div className="lobby">
        <aside className="stack">
          <section className="stack panel">
            <h3>
              <Users /> Players ({players.length})
            </h3>
            {players.map((p) => (
              <div className="person" key={p.peerId}>
                <span className={`avatar ${p.avatarColor}`}>{p.name[0]}</span>
                <strong>
                  {p.name}
                  {p.peerId === session.id ? ' (you)' : ''}
                </strong>
                {p.isHost && <Crown size={18} aria-label="Host" />}
                <small>{p.ready ? `${p.trackCount} songs` : 'Syncing…'}</small>
              </div>
            ))}
            {players.length === 1 && (
              <p className="hint">Invite friends or start a solo game.</p>
            )}
          </section>
          <section className="panel stack">
            <h3>
              <SlidersHorizontal /> Game settings
            </h3>
            {settingsOptions.map(([key, label, values]) => (
              <label className="row" key={key}>
                {label}
                <select
                  value={settings[key]}
                  disabled={!session.hosting}
                  onChange={(e) => {
                    const next = { ...settings, [key]: Number(e.target.value) }
                    next.answerTimeSec = Math.max(
                      next.answerTimeSec,
                      next.snippetDurationSec,
                    )
                    session.configure(next)
                  }}
                >
                  {values.map((n) => (
                    <option
                      key={n}
                      value={n}
                      disabled={
                        key === 'answerTimeSec' &&
                        n < settings.snippetDurationSec
                      }
                    >
                      {n}
                      {key !== 'totalRounds' ? 's' : ''}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </section>
        </aside>
        <MusicLibraryPanel
          tracks={tracks}
          share={share}
          syncing={session.get().syncing}
        />
      </div>
      <div className="row panel start">
        <div>
          <h3>
            {songCount} {songCount === 1 ? 'song' : 'songs'} in the mix
          </h3>
          <p className="hint">
            {!ready
              ? 'Songs still syncing won’t be included.'
              : !songCount
                ? 'Add music to get started.'
                : `${Math.min(songCount, settings.totalRounds)} rounds · ${settings.snippetDurationSec}s clips`}
          </p>
        </div>
        {session.hosting ? (
          <button
            disabled={!songCount}
            className="btn yellow"
            onClick={() => session.start()}
          >
            <Play fill="currentColor" />
            Start game
          </button>
        ) : (
          <strong>Waiting for host</strong>
        )}
      </div>
    </>
  )
}
