import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  ArrowRight,
  CircleHelp,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  Smile,
  Zap,
} from 'lucide-react'
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { Session } from './game/session'
import { generateRoomCode, parseInvite } from './p2p/protocol'
import { createRoomTransport } from './p2p/roomTransport'
import {
  createManualWebRtcController,
  type ManualWebRtcController,
} from './p2p/manualWebRtcTransport'
import { loadStarterPack } from './services/itunes'
import { ManualWebRtcModal } from './components/ManualWebRtcModal'
import { Dialog } from './components/Dialog'
import { Packs } from './components/Packs'
import { LobbyView } from './components/LobbyView'
import { RoundView } from './components/RoundView'
import { GameOverView } from './components/GameOverView'
import mascot from './assets/groove.svg'
import type { Track } from './types'

type Room = {
  session: Session
  code: string
  manual?: ManualWebRtcController
  solo?: boolean
  shared?: Track[]
}
type Modal = 'join' | 'help' | 'name' | 'pair' | 'leave' | null
const resumeKey = 'songclash_tab'
const invite = parseInvite(location.hash)

async function online(
  code: string,
  host: string,
  name: string,
  creating = false,
  resume = false,
): Promise<Room> {
  const previous = resume
    ? JSON.parse(sessionStorage.getItem(resumeKey) ?? 'null')
    : null
  const restore = previous?.code === code && previous?.host === host
  const secret = restore
    ? Uint8Array.from(previous.secret)
    : generateSecretKey()
  if (creating) host = getPublicKey(secret)
  const transport = await createRoomTransport(code, secret, host)
  const session = new Session(transport, host === transport.selfId, name, host)
  const shared: Track[] = restore ? (previous.shared ?? []) : []
  if (shared.length) session.profile(name, shared)
  sessionStorage.setItem(
    resumeKey,
    JSON.stringify({ code, host, secret: Array.from(secret), shared }),
  )
  return { session, code, shared }
}

function nickname() {
  const saved = localStorage.getItem('songclash_name')
  if (saved && saved !== 'Player') return saved
  const generated =
    sessionStorage.getItem('songclash_dj') ??
    `DJ ${Math.floor(Math.random() * 900) + 100}`
  sessionStorage.setItem('songclash_dj', generated)
  return generated
}

export default function App() {
  const [initialName] = useState(nickname)
  const [name, setName] = useState(initialName)
  const [room, setRoom] = useState<Room | null>(null)
  const [modal, setModal] = useState<Modal>(null)
  const [error, setError] = useState(
    location.search.includes('room=')
      ? 'This room link is from an older version. Ask the host for a new link.'
      : '',
  )
  const [busy, setBusy] = useState(invite ? 'join' : '')
  const close = () => {
    setModal(null)
    setError('')
  }
  const session = room?.session

  useEffect(() => {
    if (!invite) return
    let cancelled = false
    const timer = setTimeout(() => {
      const reload =
        (
          performance.getEntriesByType(
            'navigation',
          )[0] as PerformanceNavigationTiming
        )?.type === 'reload'
      void online(invite.code, invite.host, initialName, false, reload)
        .then((r) => {
          if (cancelled) r.session.close()
          else setRoom(r)
        })
        .catch(() =>
          setError('Could not open this invite. Check the link and try again.'),
        )
        .finally(() => setBusy(''))
    }, 0)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // An incoming link is consumed only on initial navigation.
  }, [initialName])

  useEffect(() => () => session?.close(), [session])

  async function enter(input?: string) {
    const target =
      input === undefined
        ? { code: generateRoomCode(), host: '' }
        : parseInvite(input)
    if (!target)
      return setError(
        'Enter the 12-character room code or paste the invite link.',
      )
    setBusy('join')
    try {
      setRoom(await online(target.code, target.host, name, input === undefined))
      close()
    } catch {
      setError(
        'Could not open a room. Use a secure browser window and try again.',
      )
    } finally {
      setBusy('')
    }
  }

  function manual(hosting: boolean, pack?: Track[]) {
    const controller = createManualWebRtcController()
    const session = new Session(controller.transport, hosting, name)
    setRoom({ session, code: '', manual: controller, solo: !!pack })
    close()
    if (pack) {
      session.profile(name, pack)
      session.start()
    } else setModal('pair')
  }

  async function practice(id: string) {
    setBusy(id)
    setError('')
    try {
      const tracks = await loadStarterPack(id)
      if (!tracks.length) throw Error()
      manual(true, tracks)
    } catch {
      setError('No previews loaded. Check your connection or try another pack.')
    } finally {
      setBusy('')
    }
  }

  function leave() {
    history.replaceState(null, '', location.pathname)
    sessionStorage.removeItem(resumeKey)
    setRoom(null)
    close()
  }

  return (
    <div className="shell">
      <header>
        <div className="logo">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" />
          SongClash
        </div>
        <nav>
          {!room && (
            <button onClick={() => setModal('help')} aria-label="How to play">
              <CircleHelp /> <span>How to play</span>
            </button>
          )}
          <button
            className="profile"
            onClick={() => setModal('name')}
            aria-label={`Edit name: ${name}`}
          >
            <Smile />
            <span>{name}</span>
            <Pencil size={15} />
          </button>
          {room && (
            <button
              onClick={() => (room.solo ? leave() : setModal('leave'))}
              aria-label="Leave"
            >
              <LogOut />
              <span>Leave</span>
            </button>
          )}
        </nav>
      </header>
      {!modal && error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      {room ? (
        <Play
          room={room}
          name={name}
          pair={() => setModal('pair')}
          leave={leave}
        />
      ) : (
        <main>
          <section className="hero">
            <h1>
              Guess the
              <br />
              <span>song.</span>
              <svg viewBox="0 0 82 100" aria-hidden="true">
                <path d="M8 36 23 2l10 5-18 33zm12 14 46-30 6 11-48 25zm5 15 50-1-1 12-49-4z" />
              </svg>
            </h1>
            <img
              src={mascot}
              className="mascot"
              alt="A dancing vinyl record wearing pink headphones"
            />
            <p>
              Turn your playlists into a guessing game. Listen to a clip and
              beat your friends to the right song.
            </p>
            <div className="actions">
              <button
                className="btn yellow"
                disabled={!!busy}
                onClick={() => enter()}
              >
                <Plus /> Create room
              </button>
              <button
                className="btn"
                disabled={!!busy}
                onClick={() => {
                  close()
                  setModal('join')
                }}
              >
                <LogIn /> Join room
              </button>
            </div>
            {busy === 'join' && <p role="status">Opening room…</p>}
          </section>
          <section className="quick">
            <div className="quick-heading">
              <Zap fill="var(--yellow)" />
              <h2>Quick play</h2>
              <p>Practice solo with a starter pack</p>
            </div>
            <Packs busy={busy} load={practice} />
          </section>
        </main>
      )}
      {modal === 'name' && (
        <Dialog title="Your name" close={close}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const next = String(
                new FormData(e.currentTarget).get('name'),
              ).trim()
              if (!next) return
              setName(next)
              localStorage.setItem('songclash_name', next)
              session?.profile(next)
              close()
            }}
          >
            <input
              name="name"
              aria-label="Display name"
              defaultValue={name}
              maxLength={22}
              required
              pattern=".*\S.*"
              onFocus={(e) => e.target.select()}
            />
            <button className="btn yellow">Save name</button>
          </form>
        </Dialog>
      )}
      {modal === 'join' && (
        <Dialog title="Join a room" close={close}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              void enter(String(new FormData(e.currentTarget).get('code')))
            }}
          >
            <label>
              Room code or invite link
              <input
                name="code"
                autoComplete="off"
                placeholder="XXXX XXXX XXXX"
                required
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <button disabled={!!busy} className="btn yellow">
              Join room <ArrowRight />
            </button>
          </form>
        </Dialog>
      )}
      {modal === 'help' && (
        <Dialog title="How to play" close={close}>
          <p>
            <b>1. Invite your friends.</b> Create a room and share the link, QR
            code or room code. Keep the host tab open.
          </p>
          <p>
            <b>2. Pick your music.</b> Add songs from Spotify or Apple Music,
            search, or choose a starter pack.
          </p>
          <p>
            <b>3. Name that tune.</b> Listen to the clip and pick one of four
            answers. Fast guesses and streaks earn more points.
          </p>
          <details>
            <summary>Connection options</summary>
            <p>
              Rooms use public relays to introduce players and carry encrypted
              messages if a direct connection fails. Share invites only with
              friends. Direct connections can reveal your IP to the other
              player.
            </p>
            <p>
              For direct-only play, exchange pairing messages yourself. Some
              networks block this.
            </p>
            <div className="actions">
              <button className="btn small" onClick={() => manual(true)}>
                Host direct
              </button>
              <button className="btn small" onClick={() => manual(false)}>
                Join direct
              </button>
            </div>
          </details>
        </Dialog>
      )}
      {modal === 'pair' && room?.manual && (
        <ManualWebRtcModal
          role={room.session.hosting ? 'host' : 'guest'}
          controller={room.manual}
          onClose={close}
        />
      )}
      {modal === 'leave' && (
        <Dialog
          title={session?.hosting ? 'End this room?' : 'Leave this room?'}
          close={close}
        >
          {session?.hosting && <p>This ends the game for everyone.</p>}
          <div className="actions">
            <button className="btn" onClick={close}>
              Stay
            </button>
            <button className="btn pink" onClick={leave}>
              Leave
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}

function Play({
  room,
  name,
  pair,
  leave,
}: {
  room: Room
  name: string
  pair: () => void
  leave: () => void
}) {
  const { session, code, solo } = room
  const { state, status, error, ended } = useSyncExternalStore(
    session.subscribe,
    session.get,
  )
  const [tracks, setTracks] = useState<Track[]>(room.shared ?? [])
  const host = session.host
  const url = location.origin + location.pathname + `#room=${code}&host=${host}`
  useEffect(() => {
    if (!code || !host) return
    history.replaceState(null, '', url)
    const saved = JSON.parse(sessionStorage.getItem(resumeKey) ?? 'null')
    if (saved?.code === code)
      sessionStorage.setItem(
        resumeKey,
        JSON.stringify({ ...saved, host, shared: tracks }),
      )
  }, [code, host, url, tracks])
  const retry = ['Host not found', 'Reconnecting…', 'Invites offline'].includes(
    status,
  )
  if (ended)
    return (
      <main className="match panel stack center">
        <h2>{error}</h2>
        <button className="btn" onClick={leave}>
          Back home
        </button>
      </main>
    )
  return (
    <main className="play stack">
      {!solo && (
        <div className="row connection" role="status">
          <span className={retry ? 'waiting' : ''}>{error || status}</span>
          {room.manual ? (
            <button onClick={pair}>Pair device</button>
          ) : (
            retry && <button onClick={session.retry}>Retry</button>
          )}
        </div>
      )}
      {!state.players.length ? (
        <div className="stack panel center">
          <h2>{error || status}</h2>
          <p>
            {room.manual
              ? 'Exchange pairing codes to connect.'
              : 'Check the invite and make sure your host still has the room open.'}
          </p>
          <button className="btn" onClick={leave}>
            Back home
          </button>
        </div>
      ) : state.round ? (
        <RoundView key={state.round.options[0].id} session={session} />
      ) : state.final ? (
        <GameOverView session={session} solo={solo} leave={leave} />
      ) : (
        <LobbyView
          session={session}
          code={code}
          url={url}
          tracks={tracks}
          share={(list) => {
            setTracks(list)
            session.profile(name, list)
          }}
        />
      )}
    </main>
  )
}
