import type { Track } from '../types'

interface ItunesResult {
  trackId: number
  trackName?: string
  artistName?: string
  collectionName?: string
  artworkUrl100?: string
  previewUrl?: string
  trackViewUrl?: string
}

interface ItunesSearchResponse {
  resultCount: number
  results: ItunesResult[]
}

function upscaleArtwork(url?: string): string {
  if (!url) return ''
  return url.replace(/100x100bb/g, '400x400bb')
}

export function normalizeTrackKey(title: string, artist: string): string {
  const clean = (s: string) =>
    s
      .toLowerCase()
      .replace(/\(feat\.?[^)]*\)/gi, '')
      .replace(/\[[^\]]*\]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
  return `${clean(title)}::${clean(artist)}`
}

export async function searchItunesTracks(
  query: string,
  limit = 15,
): Promise<Track[]> {
  const trimmed = query.trim()
  if (!trimmed) return []

  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
    trimmed,
  )}&media=music&entity=song&limit=${limit}`

  const res = await fetch(url)
  if (!res.ok) {
    throw new Error(`iTunes Search failed (${res.status})`)
  }
  const data = (await res.json()) as ItunesSearchResponse
  const seen = new Set<string>()
  const tracks: Track[] = []

  for (const item of data.results) {
    if (!item.previewUrl || !item.trackName || !item.artistName) continue
    const key = normalizeTrackKey(item.trackName, item.artistName)
    if (seen.has(key)) continue
    seen.add(key)

    tracks.push({
      id: `itunes-${item.trackId}`,
      title: item.trackName,
      artist: item.artistName,
      album: item.collectionName ?? '',
      artworkUrl: upscaleArtwork(item.artworkUrl100),
      previewUrl: item.previewUrl,
      provider: 'itunes',
      externalUrl: item.trackViewUrl,
    })
  }

  return tracks
}

export async function resolvePreviewUrl(
  title: string,
  artist: string,
): Promise<{ previewUrl: string; artworkUrl?: string } | null> {
  try {
    const cleanTitle = title.replace(/\(feat\.?[^)]*\)/gi, '').trim()
    const query = `${cleanTitle} ${artist}`.trim()
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
      query,
    )}&media=music&entity=song&limit=5`
    const res = await fetch(url)
    if (!res.ok) return null
    const data = (await res.json()) as ItunesSearchResponse
    const targetTitle = cleanTitle.toLowerCase()
    const targetArtist = artist.toLowerCase()

    // Prefer close match on title + artist
    const best =
      data.results.find(
        (r) =>
          r.previewUrl &&
          r.trackName?.toLowerCase().includes(targetTitle.slice(0, 12)) &&
          r.artistName?.toLowerCase().includes(targetArtist.slice(0, 8)),
      ) ?? data.results.find((r) => Boolean(r.previewUrl))

    if (!best?.previewUrl) return null
    return {
      previewUrl: best.previewUrl,
      artworkUrl: upscaleArtwork(best.artworkUrl100),
    }
  } catch {
    return null
  }
}

export interface StarterPack {
  id: string
  name: string
  description: string
  queries: string[]
}

export const STARTER_PACKS: StarterPack[] = [
  {
    id: 'pop-hits',
    name: 'Pop Anthems',
    description: 'Chart-toppers from The Weeknd, Dua Lipa, Taylor Swift & more',
    queries: [
      'Blinding Lights The Weeknd',
      'Levitating Dua Lipa',
      'Cruel Summer Taylor Swift',
      'As It Was Harry Styles',
      'bad guy Billie Eilish',
      'Espresso Sabrina Carpenter',
      'Flowers Miley Cyrus',
      'Uptown Funk Bruno Mars',
    ],
  },
  {
    id: 'hip-hop',
    name: 'Hip-Hop & Rap',
    description: 'Kendrick Lamar, Drake, Travis Scott, Kanye & classics',
    queries: [
      'HUMBLE Kendrick Lamar',
      'SICKO MODE Travis Scott',
      'Gods Plan Drake',
      'Lose Yourself Eminem',
      'Stronger Kanye West',
      'Sunflower Post Malone',
      'Not Like Us Kendrick Lamar',
      'N.Y. State of Mind Nas',
    ],
  },
  {
    id: 'indie-alt',
    name: 'Indie & Alt',
    description: 'Tame Impala, Arctic Monkeys, Frank Ocean & The Strokes',
    queries: [
      'The Less I Know The Better Tame Impala',
      'Do I Wanna Know Arctic Monkeys',
      'Redbone Childish Gambino',
      'Pink + White Frank Ocean',
      'Mr. Brightside The Killers',
      'Electric Feel MGMT',
      'Dreams Fleetwood Mac',
      'Take Me Out Franz Ferdinand',
    ],
  },
  {
    id: 'rock-classics',
    name: 'Rock Classics',
    description: 'Queen, Nirvana, Radiohead, Fleetwood Mac & Daft Punk',
    queries: [
      'Bohemian Rhapsody Queen',
      'Smells Like Teen Spirit Nirvana',
      'Creep Radiohead',
      'Hotel California Eagles',
      'Get Lucky Daft Punk',
      'Seven Nation Army White Stripes',
      'Sweet Child O Mine Guns N Roses',
      'Everlong Foo Fighters',
    ],
  },
]

export async function loadStarterPack(packId: string): Promise<Track[]> {
  const pack = STARTER_PACKS.find((p) => p.id === packId)
  if (!pack) return []

  const results = await Promise.all(
    pack.queries.map((q) => searchItunesTracks(q, 2).catch(() => [])),
  )

  const seen = new Set<string>()
  const tracks: Track[] = []
  for (const list of results) {
    const first = list[0]
    if (!first) continue
    const key = normalizeTrackKey(first.title, first.artist)
    if (seen.has(key)) continue
    seen.add(key)
    tracks.push(first)
  }
  return tracks
}
