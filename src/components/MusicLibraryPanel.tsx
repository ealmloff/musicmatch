import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Disc3,
  Loader2,
  Music2,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { useState } from 'react'
import {
  connectAndFetchAppleMusic,
  getSavedAppleDevToken,
  saveAppleDevToken,
} from '../services/appleMusic'
import {
  loadStarterPack,
  normalizeTrackKey,
  searchItunesTracks,
  STARTER_PACKS,
} from '../services/itunes'
import {
  clearSpotifyAuth,
  fetchSpotifyLikedSongs,
  getSavedSpotifyClientId,
  getSpotifyRedirectUri,
  getStoredSpotifyToken,
  saveSpotifyClientId,
  startSpotifyAuth,
} from '../services/spotify'
import type { Track } from '../types'
import { ProviderBadge } from './ProviderBadge'

interface MusicLibraryPanelProps {
  tracks: Track[]
  onAddTracks: (newTracks: Track[]) => void
  onRemoveTrack: (trackId: string) => void
  onClearTracks: () => void
  onSuggestedName?: (name: string) => void
  activeRoomCode?: string
}

export function MusicLibraryPanel({
  tracks,
  onAddTracks,
  onRemoveTrack,
  onClearTracks,
  onSuggestedName,
  activeRoomCode,
}: MusicLibraryPanelProps) {
  const [spotifyClientId, setSpotifyClientId] = useState(
    getSavedSpotifyClientId,
  )
  const [appleDevToken, setAppleDevToken] = useState(getSavedAppleDevToken)
  const [openConfig, setOpenConfig] = useState<'spotify' | 'apple' | null>(null)
  const [copiedRedirect, setCopiedRedirect] = useState(false)

  const [loadingProvider, setLoadingProvider] = useState<string | null>(null)
  const [syncProgress, setSyncProgress] = useState<{
    done: number
    total: number
  } | null>(null)
  const [statusError, setStatusError] = useState<string | null>(null)
  const [statusSuccess, setStatusSuccess] = useState<string | null>(null)

  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<Track[]>([])
  const [searching, setSearching] = useState(false)
  const [showLibrary, setShowLibrary] = useState(false)

  const spotifyCount = tracks.filter((t) => t.provider === 'spotify').length
  const appleCount = tracks.filter((t) => t.provider === 'apple').length
  const existingKeys = new Set(
    tracks.map((t) => normalizeTrackKey(t.title, t.artist)),
  )

  const handleSpotifyConnect = async () => {
    setStatusError(null)
    setStatusSuccess(null)
    const existingToken = getStoredSpotifyToken()
    if (existingToken) {
      setLoadingProvider('spotify')
      try {
        const { displayName, tracks: fetched } = await fetchSpotifyLikedSongs(
          existingToken,
          50,
          (done, total) => setSyncProgress({ done, total }),
        )
        if (displayName && onSuggestedName) onSuggestedName(displayName)
        onAddTracks(fetched)
        setStatusSuccess(`Synced ${fetched.length} playable songs from Spotify.`)
      } catch (err) {
        setStatusError(
          err instanceof Error ? err.message : 'Failed to sync Spotify songs.',
        )
      } finally {
        setLoadingProvider(null)
        setSyncProgress(null)
      }
      return
    }

    if (!spotifyClientId.trim()) {
      setOpenConfig('spotify')
      setStatusError('Enter your Spotify Client ID below to connect via PKCE.')
      return
    }

    try {
      saveSpotifyClientId(spotifyClientId)
      await startSpotifyAuth(spotifyClientId, activeRoomCode)
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : 'Could not start Spotify OAuth.',
      )
    }
  }

  const handleAppleConnect = async () => {
    setStatusError(null)
    setStatusSuccess(null)
    if (!appleDevToken.trim()) {
      setOpenConfig('apple')
      setStatusError(
        'Enter your Apple Music Developer Token (JWT) below to connect.',
      )
      return
    }

    setLoadingProvider('apple')
    try {
      saveAppleDevToken(appleDevToken)
      const fetched = await connectAndFetchAppleMusic(
        appleDevToken,
        50,
        (done, total) => setSyncProgress({ done, total }),
      )
      onAddTracks(fetched)
      setStatusSuccess(
        `Synced ${fetched.length} playable songs from Apple Music.`,
      )
      setOpenConfig(null)
    } catch (err) {
      setStatusError(
        err instanceof Error
          ? err.message
          : 'Failed to connect to Apple Music.',
      )
    } finally {
      setLoadingProvider(null)
      setSyncProgress(null)
    }
  }

  const handleLoadPack = async (packId: string) => {
    setStatusError(null)
    setStatusSuccess(null)
    setLoadingProvider(`pack-${packId}`)
    try {
      const packTracks = await loadStarterPack(packId)
      onAddTracks(packTracks)
      setStatusSuccess(`Added ${packTracks.length} songs from starter pack.`)
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : 'Could not load starter pack.',
      )
    } finally {
      setLoadingProvider(null)
    }
  }

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!searchQuery.trim()) return
    setSearching(true)
    setStatusError(null)
    try {
      const res = await searchItunesTracks(searchQuery, 12)
      setSearchResults(res)
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Search failed.')
    } finally {
      setSearching(false)
    }
  }

  const copyRedirectUri = () => {
    void navigator.clipboard.writeText(getSpotifyRedirectUri())
    setCopiedRedirect(true)
    window.setTimeout(() => setCopiedRedirect(false), 1800)
  }

  return (
    <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/70 p-5 backdrop-blur">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-zinc-100">
            <Disc3 className="h-4 w-4 text-violet-400" />
            Your Liked Songs Pool
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Connect Spotify or Apple Music (client-side, no server), or add songs
            instantly via iTunes.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowLibrary((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700/80 bg-zinc-800/80 px-3 py-1 text-xs font-medium text-zinc-200 transition hover:border-violet-500/50 hover:text-white"
        >
          <Music2 className="h-3.5 w-3.5 text-violet-400" />
          {tracks.length} {tracks.length === 1 ? 'song' : 'songs'} ready
          {showLibrary ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {/* Primary Music API Integrations */}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {/* Spotify Card */}
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-950/20 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-400 font-bold text-sm">
                S
              </div>
              <div>
                <div className="text-sm font-semibold text-zinc-100">
                  Spotify
                </div>
                <div className="text-[11px] text-zinc-400">
                  {spotifyCount > 0
                    ? `${spotifyCount} liked songs synced`
                    : 'OAuth 2.0 PKCE • Liked Songs'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                setOpenConfig(openConfig === 'spotify' ? null : 'spotify')
              }
              className="text-xs text-zinc-400 underline-offset-2 hover:text-zinc-200 hover:underline"
            >
              {openConfig === 'spotify' ? 'Hide setup' : 'API Key'}
            </button>
          </div>

          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={loadingProvider !== null}
              onClick={handleSpotifyConnect}
              className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              {loadingProvider === 'spotify' ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {syncProgress
                    ? `Resolving ${syncProgress.done}/${syncProgress.total}`
                    : 'Connecting...'}
                </>
              ) : getStoredSpotifyToken() ? (
                'Sync Liked Songs'
              ) : (
                'Connect Spotify'
              )}
            </button>
            {getStoredSpotifyToken() && (
              <button
                type="button"
                onClick={() => {
                  clearSpotifyAuth()
                  setStatusSuccess('Disconnected Spotify session.')
                }}
                className="rounded-lg border border-zinc-700 px-2.5 py-2 text-xs text-zinc-400 hover:text-zinc-200"
              >
                Logout
              </button>
            )}
          </div>
        </div>

        {/* Apple Music Card */}
        <div className="rounded-xl border border-rose-500/25 bg-rose-950/20 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-500/20 text-rose-400 font-bold text-sm">
                A
              </div>
              <div>
                <div className="text-sm font-semibold text-zinc-100">
                  Apple Music
                </div>
                <div className="text-[11px] text-zinc-400">
                  {appleCount > 0
                    ? `${appleCount} library songs synced`
                    : 'MusicKit JS v3 • Library Songs'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                setOpenConfig(openConfig === 'apple' ? null : 'apple')
              }
              className="text-xs text-zinc-400 underline-offset-2 hover:text-zinc-200 hover:underline"
            >
              {openConfig === 'apple' ? 'Hide setup' : 'Dev Token'}
            </button>
          </div>

          <div className="mt-3">
            <button
              type="button"
              disabled={loadingProvider !== null}
              onClick={handleAppleConnect}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-rose-500 px-3 py-2 text-xs font-semibold text-white transition hover:bg-rose-400 disabled:opacity-50"
            >
              {loadingProvider === 'apple' ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {syncProgress
                    ? `Resolving ${syncProgress.done}/${syncProgress.total}`
                    : 'Authorizing...'}
                </>
              ) : (
                'Connect Apple Music'
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Expandable Spotify PKCE Setup */}
      {openConfig === 'spotify' && (
        <div className="mt-3 rounded-xl border border-emerald-500/30 bg-zinc-950/80 p-3.5 text-xs">
          <div className="font-semibold text-emerald-300">
            Spotify Client-Side PKCE Setup (No Server Required)
          </div>
          <p className="mt-1 text-zinc-400">
            Create an app in the Spotify Developer Dashboard, add this Redirect
            URI, and paste your Client ID:
          </p>
          <div className="mt-2 flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-[11px] text-zinc-300">
            <span className="truncate flex-1">{getSpotifyRedirectUri()}</span>
            <button
              type="button"
              onClick={copyRedirectUri}
              className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300"
            >
              <Copy className="h-3 w-3" />
              {copiedRedirect ? 'Copied' : 'Copy'}
            </button>
          </div>
          <div className="mt-2 flex gap-2">
            <input
              type="text"
              value={spotifyClientId}
              onChange={(e) => setSpotifyClientId(e.target.value)}
              placeholder="Paste Spotify Client ID..."
              className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                saveSpotifyClientId(spotifyClientId)
                setStatusSuccess('Saved Spotify Client ID.')
              }}
              className="rounded-lg bg-zinc-800 px-3 py-1.5 font-medium text-zinc-200 hover:bg-zinc-700"
            >
              Save
            </button>
          </div>
        </div>
      )}

      {/* Expandable Apple MusicKit Setup */}
      {openConfig === 'apple' && (
        <div className="mt-3 rounded-xl border border-rose-500/30 bg-zinc-950/80 p-3.5 text-xs">
          <div className="font-semibold text-rose-300">
            Apple MusicKit JS v3 Setup (No Server Required)
          </div>
          <p className="mt-1 text-zinc-400">
            Paste a signed Apple Music Developer Token (ES256 JWT from your
            Apple Developer MusicKit key). MusicKit authorizes your Apple Music
            library directly in the browser.
          </p>
          <div className="mt-2 flex gap-2">
            <input
              type="password"
              value={appleDevToken}
              onChange={(e) => setAppleDevToken(e.target.value)}
              placeholder="Paste Apple Music Developer Token (JWT)..."
              className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                saveAppleDevToken(appleDevToken)
                setStatusSuccess('Saved Apple Music Developer Token.')
              }}
              className="rounded-lg bg-zinc-800 px-3 py-1.5 font-medium text-zinc-200 hover:bg-zinc-700"
            >
              Save
            </button>
          </div>
        </div>
      )}

      {/* Status alerts */}
      {statusError && (
        <div className="mt-3 rounded-lg border border-red-500/30 bg-red-950/30 px-3 py-2 text-xs text-red-300">
          {statusError}
        </div>
      )}
      {statusSuccess && (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-300">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          {statusSuccess}
        </div>
      )}

      {/* Instant Quick Packs & iTunes Search */}
      <div className="mt-4 border-t border-zinc-800/80 pt-4">
        <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-300">
          <Sparkles className="h-3.5 w-3.5 text-violet-400" />
          Instant Play Packs (Real 30s Apple/iTunes Previews — No Key Needed)
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {STARTER_PACKS.map((pack) => {
            const busy = loadingProvider === `pack-${pack.id}`
            return (
              <button
                key={pack.id}
                type="button"
                disabled={loadingProvider !== null}
                onClick={() => handleLoadPack(pack.id)}
                title={pack.description}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-800/70 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-violet-500/50 hover:bg-violet-500/10 hover:text-white disabled:opacity-50"
              >
                {busy ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Plus className="h-3 w-3 text-violet-400" />
                )}
                {pack.name}
              </button>
            )
          })}
        </div>

        {/* Direct Song Search */}
        <form onSubmit={handleSearch} className="mt-3 flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search any song or artist to add to your liked pool..."
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950/80 py-2 pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-violet-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={searching || !searchQuery.trim()}
            className="rounded-lg border border-zinc-700 bg-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-700 disabled:opacity-50"
          >
            {searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Search'}
          </button>
        </form>

        {searchResults.length > 0 && (
          <div className="mt-2.5 max-h-44 space-y-1 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950/80 p-2">
            {searchResults.map((track) => {
              const alreadyAdded = existingKeys.has(
                normalizeTrackKey(track.title, track.artist),
              )
              return (
                <div
                  key={track.id}
                  className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-zinc-900"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {track.artworkUrl ? (
                      <img
                        src={track.artworkUrl}
                        alt=""
                        className="h-8 w-8 rounded object-cover"
                      />
                    ) : (
                      <div className="h-8 w-8 rounded bg-zinc-800" />
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-zinc-100">
                        {track.title}
                      </div>
                      <div className="truncate text-[11px] text-zinc-400">
                        {track.artist}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={alreadyAdded}
                    onClick={() => onAddTracks([track])}
                    className={`shrink-0 rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                      alreadyAdded
                        ? 'bg-zinc-800 text-zinc-500'
                        : 'bg-violet-500/20 text-violet-300 hover:bg-violet-500/30'
                    }`}
                  >
                    {alreadyAdded ? 'Added' : '+ Add'}
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Loaded Track Pool Drawer */}
      {showLibrary && (
        <div className="mt-4 border-t border-zinc-800/80 pt-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-400">
              Songs in your pool ({tracks.length})
            </span>
            {tracks.length > 0 && (
              <button
                type="button"
                onClick={onClearTracks}
                className="text-xs text-red-400 hover:text-red-300"
              >
                Clear all
              </button>
            )}
          </div>
          {tracks.length === 0 ? (
            <p className="py-4 text-center text-xs text-zinc-500">
              No songs yet. Connect Spotify/Apple Music or pick a starter pack
              above.
            </p>
          ) : (
            <div className="max-h-52 space-y-1 overflow-y-auto pr-1">
              {tracks.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-zinc-950/60 px-2.5 py-1.5"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {t.artworkUrl ? (
                      <img
                        src={t.artworkUrl}
                        alt=""
                        className="h-7 w-7 rounded object-cover"
                      />
                    ) : (
                      <div className="h-7 w-7 rounded bg-zinc-800" />
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-zinc-200">
                        {t.title}
                      </div>
                      <div className="truncate text-[11px] text-zinc-400">
                        {t.artist}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <ProviderBadge provider={t.provider} compact />
                    <button
                      type="button"
                      onClick={() => onRemoveTrack(t.id)}
                      className="text-zinc-500 hover:text-red-400"
                      aria-label={`Remove ${t.title}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
