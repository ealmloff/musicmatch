import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Disc3,
  Loader2,
  Music2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react'
import { useRef, useState } from 'react'
import {
  loadStarterPack,
  normalizeTrackKey,
  searchItunesTracks,
  STARTER_PACKS,
} from '../services/itunes'
import { importMusicFromInput } from '../services/linkImporter'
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
}: MusicLibraryPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [pasteInput, setPasteInput] = useState('')
  const [loadingLabel, setLoadingLabel] = useState<string | null>(null)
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

  const existingKeys = new Set(
    tracks.map((t) => normalizeTrackKey(t.title, t.artist)),
  )

  const runImport = async (rawText: string) => {
    const trimmed = rawText.trim()
    if (!trimmed) return
    setStatusError(null)
    setStatusSuccess(null)
    setLoadingLabel('Importing...')
    setSyncProgress(null)
    try {
      const { tracks: imported, summary } = await importMusicFromInput(
        trimmed,
        (done, total) => setSyncProgress({ done, total }),
      )
      if (imported.length === 0) {
        setStatusError(
          'Found tracks, but none had playable 30s previews available.',
        )
      } else {
        onAddTracks(imported)
        setStatusSuccess(summary)
        setPasteInput('')
      }
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : 'Could not import songs.',
      )
    } finally {
      setLoadingLabel(null)
      setSyncProgress(null)
    }
  }

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    await runImport(pasteInput)
  }

  const handlePasteFromClipboard = async () => {
    setStatusError(null)
    try {
      const text = await navigator.clipboard.readText()
      if (!text.trim()) {
        setStatusError('Clipboard is empty.')
        return
      }
      setPasteInput(text)
      await runImport(text)
    } catch {
      setStatusError(
        'Paste directly into the box below with Ctrl/Cmd+V (clipboard permission blocked).',
      )
    }
  }

  const handleFileUpload = async (file: File) => {
    const text = await file.text()
    await runImport(text)
  }

  const handleLoadPack = async (packId: string) => {
    setStatusError(null)
    setStatusSuccess(null)
    setLoadingLabel(`pack-${packId}`)
    try {
      const packTracks = await loadStarterPack(packId)
      onAddTracks(packTracks)
      setStatusSuccess(`Added ${packTracks.length} songs from starter pack.`)
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : 'Could not load starter pack.',
      )
    } finally {
      setLoadingLabel(null)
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

  const isImporting = loadingLabel === 'Importing...'

  return (
    <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/70 p-5 backdrop-blur">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-zinc-100">
            <Disc3 className="h-4 w-4 text-violet-400" />
            Import from Spotify or Apple Music
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
              No API Key
            </span>
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Paste any Spotify or Apple Music playlist/album link — or press{' '}
            <kbd className="rounded border border-zinc-700 bg-zinc-800 px-1 py-0.5 font-mono text-[10px] text-zinc-200">
              Cmd/Ctrl+A
            </kbd>{' '}
            →{' '}
            <kbd className="rounded border border-zinc-700 bg-zinc-800 px-1 py-0.5 font-mono text-[10px] text-zinc-200">
              C
            </kbd>{' '}
            on your Liked Songs and paste!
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

      {/* Zero-Key Universal Spotify & Apple Music Importer */}
      <form onSubmit={handleImportSubmit} className="mt-4 space-y-2.5">
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            const file = e.dataTransfer.files?.[0]
            if (file) {
              void handleFileUpload(file)
              return
            }
            const droppedText = e.dataTransfer.getData('text/plain')
            if (droppedText) {
              setPasteInput(droppedText)
              void runImport(droppedText)
            }
          }}
        >
          <textarea
            rows={2}
            value={pasteInput}
            onChange={(e) => setPasteInput(e.target.value)}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData('text/plain')
              if (
                pasted &&
                (pasted.includes('open.spotify.com/') ||
                  pasted.includes('music.apple.com/'))
              ) {
                e.preventDefault()
                setPasteInput(pasted)
                void runImport(pasted)
              }
            }}
            placeholder="Paste a Spotify or Apple Music link, copied Liked Songs, or drop a CSV/XML playlist..."
            className="w-full rounded-xl border border-zinc-700/80 bg-zinc-950/90 px-3.5 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-violet-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={loadingLabel !== null || !pasteInput.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-violet-600 px-4 py-2 text-xs font-bold text-white shadow transition hover:opacity-95 disabled:opacity-40"
          >
            {isImporting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {syncProgress
                  ? `Importing ${syncProgress.done}/${syncProgress.total}`
                  : 'Importing...'}
              </>
            ) : (
              'Import Songs'
            )}
          </button>

          <button
            type="button"
            disabled={loadingLabel !== null}
            onClick={handlePasteFromClipboard}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800 px-3.5 py-2 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-700 disabled:opacity-40"
          >
            <ClipboardPaste className="h-3.5 w-3.5 text-emerald-400" />
            Paste &amp; Import
          </button>

          <button
            type="button"
            disabled={loadingLabel !== null}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-300 transition hover:bg-zinc-700 disabled:opacity-40"
          >
            <Upload className="h-3.5 w-3.5 text-rose-400" />
            CSV / XML / TXT
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xml,.txt,.m3u,.m3u8"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void handleFileUpload(file)
              e.target.value = ''
            }}
          />
        </div>
      </form>

      {/* Progress Bar */}
      {isImporting && syncProgress && syncProgress.total > 0 && (
        <div className="mt-3">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-violet-500 transition-all duration-150"
              style={{
                width: `${Math.round(
                  (syncProgress.done / syncProgress.total) * 100,
                )}%`,
              }}
            />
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

      {/* Instant Quick Packs & Direct Search */}
      <div className="mt-4 border-t border-zinc-800/80 pt-4">
        <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-300">
          <Sparkles className="h-3.5 w-3.5 text-violet-400" />
          Quick Starter Packs &amp; Song Search
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {STARTER_PACKS.map((pack) => {
            const busy = loadingLabel === `pack-${pack.id}`
            return (
              <button
                key={pack.id}
                type="button"
                disabled={loadingLabel !== null}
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

        <form onSubmit={handleSearch} className="mt-3 flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search any song or artist to add..."
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950/80 py-2 pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-violet-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={searching || !searchQuery.trim()}
            className="rounded-lg border border-zinc-700 bg-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-700 disabled:opacity-50"
          >
            {searching ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              'Search'
            )}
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
              No songs yet. Paste a Spotify/Apple Music link or pick a starter
              pack above.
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
