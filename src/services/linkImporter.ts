import type { MusicProvider, Track } from '../types'
import { normalizeTrackKey, resolvePreviewUrl } from './itunes'

interface RawSongRef {
  title: string
  artist: string
  provider: MusicProvider
  externalUrl?: string
}

interface ItunesLookupTrack {
  wrapperType?: string
  kind?: string
  trackId?: number
  trackName?: string
  artistName?: string
  collectionName?: string
  artworkUrl100?: string
  previewUrl?: string
  trackViewUrl?: string
}

function upscaleArtwork(url?: string): string {
  return url ? url.replace(/100x100bb/g, '400x400bb') : ''
}

function cleanMarkdownText(s: string): string {
  return s
    .replace(/\\([[\]()*_`])/g, '$1')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function parseSpotifyEmbedMarkdown(markdown: string): RawSongRef[] {
  const tracks: RawSongRef[] = []
  const lines = markdown.split(/\r?\n/)
  let pendingTitle: string | null = null

  for (const rawLine of lines) {
    const line = rawLine.trim()
    // Match "1.   ### Song Title" or "### Song Title"
    const titleMatch = line.match(/^(?:\d+\.\s+)?###\s+(.+)$/)
    if (titleMatch) {
      pendingTitle = cleanMarkdownText(titleMatch[1])
      continue
    }

    const artistMatch = line.match(/^####\s+(.+)$/)
    if (artistMatch && pendingTitle) {
      let artist = cleanMarkdownText(artistMatch[1])
      // Spotify embed prefixes explicit tracks with "E "
      artist = artist.replace(/^E\s+/, '').trim()
      if (pendingTitle && artist) {
        tracks.push({
          title: pendingTitle,
          artist,
          provider: 'spotify',
        })
      }
      pendingTitle = null
    }
  }

  return tracks
}

export function parseApplePlaylistMarkdown(markdown: string): {
  songIds: string[]
  fallbackRefs: RawSongRef[]
} {
  const songIds: string[] = []
  const seenIds = new Set<string>()
  const fallbackRefs: RawSongRef[] = []

  // Extract Apple Music song links: [Title](https://music.apple.com/.../song/.../123456789)
  const songLinkRegex =
    /\[([^\]]+)\]\(https:\/\/music\.apple\.com\/[^)\s]*\/song\/[^)\s/]+\/(\d+)[^)]*\)/g
  let m: RegExpExecArray | null
  while ((m = songLinkRegex.exec(markdown)) !== null) {
    const id = m[2]
    if (!seenIds.has(id)) {
      seenIds.add(id)
      songIds.push(id)
    }
  }

  return { songIds, fallbackRefs }
}

export function parsePlainTextOrCsv(text: string): RawSongRef[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  if (lines.length === 0) return []

  // Check if Exportify / standard CSV with header row
  const headerLower = lines[0].toLowerCase()
  if (
    headerLower.includes('track name') &&
    (headerLower.includes('artist name') || headerLower.includes('artist(s)'))
  ) {
    const cols = splitCsvRow(lines[0]).map((c) => c.toLowerCase().trim())
    const titleIdx = cols.findIndex((c) => c.includes('track name'))
    const artistIdx = cols.findIndex((c) => c.includes('artist'))
    const results: RawSongRef[] = []
    for (let i = 1; i < lines.length; i++) {
      const row = splitCsvRow(lines[i])
      const title = row[titleIdx]?.trim()
      const artist = row[artistIdx]?.split(',')[0]?.trim()
      if (title && artist) {
        results.push({ title, artist, provider: 'spotify' })
      }
    }
    return results
  }

  // Check if Apple Music / iTunes exported tab-separated text (Name\tArtist\t...)
  if (
    lines[0].includes('\t') &&
    lines[0].toLowerCase().startsWith('name\tartist')
  ) {
    const results: RawSongRef[] = []
    for (let i = 1; i < lines.length; i++) {
      const parts = lines[i].split('\t')
      const title = parts[0]?.trim()
      const artist = parts[1]?.trim()
      if (title && artist) {
        results.push({ title, artist, provider: 'apple' })
      }
    }
    return results
  }

  // Check if Apple Music Library XML plist
  if (text.includes('<key>Name</key>') && text.includes('<key>Artist</key>')) {
    const results: RawSongRef[] = []
    const dictBlocks = text.split(/<dict>/)
    for (const block of dictBlocks) {
      const nameMatch = block.match(/<key>Name<\/key>\s*<string>([^<]+)<\/string>/)
      const artistMatch = block.match(
        /<key>Artist<\/key>\s*<string>([^<]+)<\/string>/,
      )
      if (nameMatch && artistMatch) {
        results.push({
          title: decodeXmlEntities(nameMatch[1]),
          artist: decodeXmlEntities(artistMatch[1]),
          provider: 'apple',
        })
      }
    }
    return results
  }

  // Otherwise parse "Title - Artist", "Title — Artist", "Title by Artist", or tab-separated
  const results: RawSongRef[] = []
  for (const line of lines) {
    if (line.startsWith('#') || line.startsWith('http://') || line.startsWith('https://')) {
      continue
    }
    if (line.includes('\t')) {
      const [a, b] = line.split('\t').map((s) => s.trim())
      if (a && b) {
        results.push({ title: a, artist: b, provider: 'itunes' })
        continue
      }
    }
    const dashMatch = line.match(/^(.+?)\s+[-–—]\s+(.+)$/)
    if (dashMatch) {
      results.push({
        title: dashMatch[1].trim(),
        artist: dashMatch[2].trim(),
        provider: 'itunes',
      })
      continue
    }
    const byMatch = line.match(/^(.+?)\s+by\s+(.+)$/i)
    if (byMatch) {
      results.push({
        title: byMatch[1].trim(),
        artist: byMatch[2].trim(),
        provider: 'itunes',
      })
    }
  }
  return results
}

function splitCsvRow(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"'
        i += 1
      } else {
        inQuotes = !inQuotes
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur)
      cur = ''
    } else {
      cur += ch
    }
  }
  out.push(cur)
  return out
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
}

async function lookupItunesIds(
  ids: string[],
  provider: MusicProvider,
  onProgress?: (done: number, total: number) => void,
): Promise<Track[]> {
  const tracks: Track[] = []
  const seen = new Set<string>()
  const uniqueIds = Array.from(new Set(ids)).slice(0, 60)
  const BATCH = 20
  let done = 0
  onProgress?.(0, uniqueIds.length)

  for (let i = 0; i < uniqueIds.length; i += BATCH) {
    const slice = uniqueIds.slice(i, i + BATCH)
    const res = await fetch(
      `https://itunes.apple.com/lookup?id=${slice.join(',')}&entity=song`,
    )
    if (res.ok) {
      const data = (await res.json()) as { results?: ItunesLookupTrack[] }
      for (const item of data.results ?? []) {
        if (
          item.wrapperType !== 'track' ||
          !item.previewUrl ||
          !item.trackName ||
          !item.artistName
        ) {
          continue
        }
        const key = normalizeTrackKey(item.trackName, item.artistName)
        if (seen.has(key)) continue
        seen.add(key)
        tracks.push({
          id: `${provider}-${item.trackId}`,
          title: item.trackName,
          artist: item.artistName,
          album: item.collectionName ?? '',
          artworkUrl: upscaleArtwork(item.artworkUrl100),
          previewUrl: item.previewUrl,
          provider,
          externalUrl: item.trackViewUrl,
        })
      }
    }
    done = Math.min(uniqueIds.length, done + slice.length)
    onProgress?.(done, uniqueIds.length)
  }

  return tracks
}

async function resolveSongRefs(
  refs: RawSongRef[],
  onProgress?: (done: number, total: number) => void,
): Promise<Track[]> {
  const seen = new Set<string>()
  const unique = refs
    .filter((r) => {
      const key = normalizeTrackKey(r.title, r.artist)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, 50)

  const tracks: Track[] = []
  let completed = 0
  const total = unique.length
  onProgress?.(0, total)

  const BATCH = 5
  for (let i = 0; i < unique.length; i += BATCH) {
    const batch = unique.slice(i, i + BATCH)
    const resolved = await Promise.all(
      batch.map(async (ref, idx): Promise<Track | null> => {
        const primaryArtist = ref.artist.split(',')[0]?.trim() || ref.artist
        const found = await resolvePreviewUrl(ref.title, primaryArtist)
        completed += 1
        onProgress?.(completed, total)
        if (!found) return null
        return {
          id: `${ref.provider}-${Date.now()}-${i + idx}-${Math.random().toString(36).slice(2, 6)}`,
          title: ref.title,
          artist: ref.artist,
          album: '',
          artworkUrl: found.artworkUrl ?? '',
          previewUrl: found.previewUrl,
          provider: ref.provider,
          externalUrl: ref.externalUrl,
        }
      }),
    )
    for (const t of resolved) {
      if (t) tracks.push(t)
    }
  }

  return tracks
}

async function importSpotifyTrackUrls(
  trackUrls: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<Track[]> {
  const uniqueUrls = Array.from(new Set(trackUrls)).slice(0, 50)
  const tracks: Track[] = []
  const seen = new Set<string>()
  let done = 0
  onProgress?.(0, uniqueUrls.length)

  const BATCH = 5
  for (let i = 0; i < uniqueUrls.length; i += BATCH) {
    const batch = uniqueUrls.slice(i, i + BATCH)
    const resolved = await Promise.all(
      batch.map(async (url): Promise<Track | null> => {
        try {
          const oembedRes = await fetch(
            `https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`,
          )
          if (!oembedRes.ok) return null
          const oembed = (await oembedRes.json()) as {
            title?: string
            thumbnail_url?: string
          }
          if (!oembed.title) return null

          // Search iTunes by exact track title to get playable 30s preview + artist
          const searchRes = await fetch(
            `https://itunes.apple.com/search?term=${encodeURIComponent(
              oembed.title,
            )}&media=music&entity=song&limit=5`,
          )
          if (!searchRes.ok) return null
          const searchData = (await searchRes.json()) as {
            results?: ItunesLookupTrack[]
          }
          const lowerTitle = oembed.title.toLowerCase()
          const match =
            searchData.results?.find(
              (r) =>
                r.previewUrl &&
                r.trackName?.toLowerCase() === lowerTitle,
            ) ?? searchData.results?.find((r) => Boolean(r.previewUrl))

          if (!match?.previewUrl || !match.trackName || !match.artistName) {
            return null
          }

          return {
            id: `spotify-${match.trackId ?? Date.now()}`,
            title: match.trackName,
            artist: match.artistName,
            album: match.collectionName ?? '',
            artworkUrl:
              oembed.thumbnail_url || upscaleArtwork(match.artworkUrl100),
            previewUrl: match.previewUrl,
            provider: 'spotify',
            externalUrl: url,
          }
        } catch {
          return null
        } finally {
          done += 1
          onProgress?.(done, uniqueUrls.length)
        }
      }),
    )

    for (const t of resolved) {
      if (!t) continue
      const key = normalizeTrackKey(t.title, t.artist)
      if (seen.has(key)) continue
      seen.add(key)
      tracks.push(t)
    }
  }

  return tracks
}

/**
 * Universal zero-API-key importer.
 * Accepts:
 *  - Spotify playlist / album / track URL(s) (including Cmd+A, Cmd+C from Spotify Liked Songs!)
 *  - Apple Music playlist / album / song URL(s)
 *  - Exported CSV (Exportify), Apple Music XML/TXT, or plain "Title - Artist" lists
 */
export async function importMusicFromInput(
  rawInput: string,
  onProgress?: (done: number, total: number) => void,
): Promise<{ tracks: Track[]; summary: string }> {
  const input = rawInput.trim()
  if (!input) {
    throw new Error('Paste a Spotify or Apple Music link, or song list first.')
  }

  // 1. Check for Spotify Playlist or Album URL
  const spotifyCollectionMatch = input.match(
    /https?:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(playlist|album)\/([a-zA-Z0-9]+)/,
  )
  if (spotifyCollectionMatch) {
    const [, kind, id] = spotifyCollectionMatch
    const embedUrl = `https://open.spotify.com/embed/${kind}/${id}`
    const res = await fetch(`https://r.jina.ai/${embedUrl}`)
    if (!res.ok) {
      throw new Error(
        'Could not read that Spotify link. Make sure the playlist is public!',
      )
    }
    const md = await res.text()
    const refs = parseSpotifyEmbedMarkdown(md)
    if (refs.length === 0) {
      throw new Error(
        'No tracks found in that Spotify link. Ensure the playlist is set to Public.',
      )
    }
    const tracks = await resolveSongRefs(refs, onProgress)
    return {
      tracks,
      summary: `Imported ${tracks.length} songs from Spotify ${kind}.`,
    }
  }

  // 2. Check for one or many Spotify Track URLs (e.g. Cmd+A -> Cmd+C from Spotify Liked Songs!)
  const spotifyTrackUrls = input.match(
    /https?:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/[a-zA-Z0-9]+/g,
  )
  if (spotifyTrackUrls && spotifyTrackUrls.length > 0) {
    const tracks = await importSpotifyTrackUrls(spotifyTrackUrls, onProgress)
    return {
      tracks,
      summary: `Imported ${tracks.length} Spotify ${tracks.length === 1 ? 'song' : 'songs'}.`,
    }
  }

  // 3. Check for Apple Music Playlist URL
  const applePlaylistMatch = input.match(
    /https?:\/\/music\.apple\.com\/[a-z]{2}\/playlist\/[^\s]+/,
  )
  if (applePlaylistMatch) {
    const res = await fetch(`https://r.jina.ai/${applePlaylistMatch[0]}`)
    if (!res.ok) {
      throw new Error(
        'Could not read that Apple Music playlist. Make sure it is shared publicly.',
      )
    }
    const md = await res.text()
    const { songIds } = parseApplePlaylistMarkdown(md)
    if (songIds.length === 0) {
      throw new Error('No tracks found in that Apple Music playlist.')
    }
    const tracks = await lookupItunesIds(songIds, 'apple', onProgress)
    return {
      tracks,
      summary: `Imported ${tracks.length} songs from Apple Music playlist.`,
    }
  }

  // 4. Check for Apple Music Song or Album URL(s) — direct official iTunes Lookup API!
  const appleIds: string[] = []
  const appleSongRegex =
    /https?:\/\/music\.apple\.com\/[a-z]{2}\/(?:song|album)\/[^\s?]*\/(\d+)(?:\?[^\s]*i=(\d+))?/g
  let am: RegExpExecArray | null
  while ((am = appleSongRegex.exec(input)) !== null) {
    appleIds.push(am[2] || am[1])
  }
  if (appleIds.length > 0) {
    const tracks = await lookupItunesIds(appleIds, 'apple', onProgress)
    return {
      tracks,
      summary: `Imported ${tracks.length} Apple Music ${tracks.length === 1 ? 'song' : 'songs'}.`,
    }
  }

  // 5. Fallback: CSV / Apple Music XML / Tab-separated / "Title - Artist" text
  const refs = parsePlainTextOrCsv(input)
  if (refs.length === 0) {
    throw new Error(
      'Paste a Spotify or Apple Music link, select & copy songs from Spotify/Apple Music, or paste "Song - Artist" lines.',
    )
  }

  const tracks = await resolveSongRefs(refs, onProgress)
  return {
    tracks,
    summary: `Imported ${tracks.length} songs from your list.`,
  }
}
