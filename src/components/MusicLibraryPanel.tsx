import { Check, Music2, Plus, Search, Trash2, Upload, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { maxTracks } from '../game/session'
import {
  loadStarterPack,
  normalizeTrackKey,
  searchItunesTracks,
} from '../services/itunes'
import { importMusicFromInput } from '../services/linkImporter'
import type { Track } from '../types'
import { Packs } from './Packs'

const storage = 'songclash_saved_tracks_v1'
function saved() {
  try {
    const songs: Track[] = JSON.parse(localStorage.getItem(storage) ?? '[]')
    return Array.isArray(songs) ? songs.slice(0, maxTracks) : []
  } catch {
    return []
  }
}
const key = (t: Track) => normalizeTrackKey(t.title, t.artist)

export function MusicLibraryPanel({
  tracks,
  share,
  syncing,
}: {
  tracks: Track[]
  share: (tracks: Track[]) => void
  syncing: boolean
}) {
  const [tab, setTab] = useState('Import')
  const [text, setText] = useState('')
  const [results, setResults] = useState<Track[]>([])
  const [recent, setRecent] = useState(saved)
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const active = useRef(true)
  const existing = new Set(tracks.map(key))
  const unshared = recent.filter((track) => !existing.has(key(track)))

  function update(next: Track[]) {
    if (!active.current) return
    share(next)
    const library = new Map(saved().map((track) => [key(track), track]))
    for (const track of tracks) library.delete(key(track))
    for (const track of next) library.set(key(track), track)
    const songs = Array.from(library.values()).slice(-maxTracks)
    setRecent(songs)
    try {
      localStorage.setItem(storage, JSON.stringify(songs))
    } catch {
      /* Storage is optional. */
    }
  }
  function add(list: Track[]) {
    const next = [...tracks]
    const seen = new Set(existing)
    for (const t of list)
      if (!seen.has(key(t)) && next.length < maxTracks) {
        next.push(t)
        seen.add(key(t))
      }
    if (!list.length)
      return setMessage(
        'No playable previews found. Try another link or search for a song.',
      )
    if (next.length === tracks.length)
      return setMessage(
        next.length === maxTracks
          ? 'Song limit reached.'
          : 'Already in the mix.',
      )
    update(next)
    setMessage(
      `Added ${next.length - tracks.length} to the mix.${next.length === maxTracks ? ' Song limit reached.' : ''}`,
    )
    setText('')
  }

  async function run(action: string, value: string) {
    if (busy) return
    setBusy(action)
    setMessage('')
    try {
      if (action === 'search') {
        const list = await searchItunesTracks(value, 12)
        setResults(list)
        if (!list.length) setMessage('No songs found.')
      } else if (action === 'import') {
        add(
          (
            await importMusicFromInput(value, (done, total) =>
              setMessage(`Checking previews: ${done}/${total}`),
            )
          ).tracks,
        )
      } else add(await loadStarterPack(action))
    } catch (err) {
      setMessage(
        err instanceof Error ? err.message : 'Try another song or playlist.',
      )
    } finally {
      setBusy('')
    }
  }
  function file(f?: File) {
    if (f) void f.text().then((t) => run('import', t))
  }
  return (
    <section
      className="panel stack library"
      ref={(node) => {
        active.current = !!node
      }}
    >
      <h3>
        <Music2 /> Add music
      </h3>
      <div className="tabs">
        {['Import', 'Search', 'Packs', 'My songs'].map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            onClick={() => {
              setMessage('')
              setTab(t)
            }}
          >
            {t}
            {t === 'My songs' ? ` (${tracks.length})` : ''}
          </button>
        ))}
      </div>
      {tab === 'Import' && (
        <>
          <label>
            Spotify or Apple Music
            <textarea
              rows={3}
              placeholder="Paste a public playlist link, copied songs, or a list of Song – Artist lines"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                if (e.dataTransfer.files.length) {
                  e.preventDefault()
                  file(e.dataTransfer.files[0])
                }
              }}
            />
          </label>
          <div className="actions">
            <button
              disabled={!text.trim() || !!busy}
              className="btn small pink"
              onClick={() => run('import', text)}
            >
              <Plus />
              Add songs
            </button>
            <button
              disabled={!!busy}
              className="btn small"
              onClick={() => input.current?.click()}
            >
              <Upload />
              Upload file
            </button>
            <input
              hidden
              type="file"
              accept=".xml,.csv,.txt,.m3u"
              ref={input}
              onChange={(e) => {
                file(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </div>
          <p className="hint">
            For private Liked Songs, copy tracks from Spotify or upload an
            exported CSV, TXT or XML file.
          </p>
          {!tracks.length && !!recent.length && (
            <button
              className="link"
              disabled={!!busy}
              onClick={() => setTab('My songs')}
            >
              Review {recent.length} saved songs
            </button>
          )}
        </>
      )}
      {tab === 'Packs' && <Packs load={(id) => run(id, '')} busy={busy} />}
      {tab === 'Search' && (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            void run('search', String(new FormData(e.currentTarget).get('q')))
          }}
        >
          <input
            name="q"
            aria-label="Song or artist"
            placeholder="Song or artist"
            required
          />
          <button
            disabled={!!busy}
            aria-label="Search songs"
            className="btn small yellow"
          >
            <Search />
          </button>
        </form>
      )}
      {tab === 'My songs' && (
        <>
          {!!unshared.length && (
            <button
              className="btn small pink"
              disabled={!!busy || tracks.length >= maxTracks}
              onClick={() => add(unshared)}
            >
              Add {Math.min(unshared.length, maxTracks - tracks.length)} saved
              songs
            </button>
          )}
          {!!tracks.length && (
            <button
              className="link"
              disabled={!!busy}
              onClick={() => update([])}
            >
              <Trash2 /> Delete songs in my mix
            </button>
          )}
          {!tracks.length && !unshared.length && <p>No songs added yet.</p>}
        </>
      )}
      {(tab === 'Search' || tab === 'My songs') && (
        <div className="tracklist">
          {(tab === 'Search' ? results : [...tracks, ...unshared]).map((t) => (
            <div className="person" key={key(t)}>
              {t.artworkUrl && <img alt="" src={t.artworkUrl} />}
              <div>
                <strong>{t.title}</strong>
                <small>{t.artist}</small>
              </div>
              {tab === 'My songs' && existing.has(key(t)) ? (
                <button
                  aria-label={`Remove ${t.title}`}
                  disabled={!!busy}
                  onClick={() =>
                    update(tracks.filter((track) => key(track) !== key(t)))
                  }
                >
                  <X />
                </button>
              ) : (
                <button
                  aria-label={`Add ${t.title}`}
                  disabled={!!busy || existing.has(key(t))}
                  onClick={() => add([t])}
                >
                  {existing.has(key(t)) ? <Check /> : <Plus />}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {(busy || syncing || message) && (
        <p role="status">
          {syncing ? 'Syncing…' : message || 'Loading previews…'}
        </p>
      )}
      <p className="hint privacy">
        Added songs are shared with the host and saved on this device.
      </p>
    </section>
  )
}
