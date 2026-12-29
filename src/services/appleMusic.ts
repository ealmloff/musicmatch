import type { Track } from '../types'
import { normalizeTrackKey, resolvePreviewUrl } from './itunes'

const STORAGE_APPLE_DEV_TOKEN = 'songclash_apple_dev_token'

interface MusicKitInstance {
  authorize: () => Promise<string>
  unauthorize: () => Promise<void>
  isAuthorized: boolean
  api: {
    music: (
      path: string,
      params?: Record<string, string | number>,
    ) => Promise<{
      data: {
        data?: AppleLibrarySong[]
      }
    }>
  }
}

interface MusicKitGlobal {
  configure: (config: {
    developerToken: string
    app: { name: string; build: string }
  }) => Promise<MusicKitInstance>
  getInstance: () => MusicKitInstance
}

interface AppleLibrarySong {
  id: string
  attributes?: {
    name?: string
    artistName?: string
    albumName?: string
    artwork?: { url?: string }
    playParams?: { catalogId?: string }
    previews?: Array<{ url?: string }>
    url?: string
  }
  relationships?: {
    catalog?: {
      data?: Array<{
        attributes?: {
          previews?: Array<{ url?: string }>
          artwork?: { url?: string }
          url?: string
        }
      }>
    }
  }
}

declare global {
  interface Window {
    MusicKit?: MusicKitGlobal
  }
}

export function getSavedAppleDevToken(): string {
  return (
    localStorage.getItem(STORAGE_APPLE_DEV_TOKEN) ??
    (import.meta.env.VITE_APPLE_MUSIC_DEV_TOKEN as string | undefined) ??
    ''
  )
}

export function saveAppleDevToken(token: string): void {
  localStorage.setItem(STORAGE_APPLE_DEV_TOKEN, token.trim())
}

function loadMusicKitScript(): Promise<MusicKitGlobal> {
  if (window.MusicKit) {
    return Promise.resolve(window.MusicKit)
  }

  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src*="musickit.js"]',
    )
    if (existing) {
      const onLoad = () =>
        window.MusicKit
          ? resolve(window.MusicKit)
          : reject(new Error('MusicKit failed to initialize'))
      existing.addEventListener('load', onLoad, { once: true })
      existing.addEventListener(
        'error',
        () => reject(new Error('Failed to load Apple MusicKit JS')),
        { once: true },
      )
      return
    }

    const script = document.createElement('script')
    script.src = 'https://js-cdn.music.apple.com/musickit/v3/musickit.js'
    script.async = true
    script.onload = () => {
      if (window.MusicKit) {
        resolve(window.MusicKit)
      } else {
        document.addEventListener(
          'musickitloaded',
          () => {
            if (window.MusicKit) resolve(window.MusicKit)
            else reject(new Error('MusicKit global unavailable'))
          },
          { once: true },
        )
      }
    }
    script.onerror = () =>
      reject(new Error('Could not load Apple MusicKit JS from Apple CDN'))
    document.head.appendChild(script)
  })
}

function formatAppleArtwork(url?: string): string {
  if (!url) return ''
  return url.replace('{w}', '400').replace('{h}', '400')
}

export async function connectAndFetchAppleMusic(
  developerToken: string,
  maxTracks = 50,
  onProgress?: (done: number, total: number) => void,
): Promise<Track[]> {
  const cleanToken = developerToken.trim()
  if (!cleanToken) {
    throw new Error('Please paste your Apple Music Developer Token (JWT).')
  }
  saveAppleDevToken(cleanToken)

  const MusicKit = await loadMusicKitScript()
  const instance = await MusicKit.configure({
    developerToken: cleanToken,
    app: {
      name: 'SongClash',
      build: '1.0.0',
    },
  })

  await instance.authorize()

  const rawSongs: AppleLibrarySong[] = []

  // Fetch user's Apple Music library songs (with catalog relationship for preview URLs)
  const libraryResp = await instance.api.music('/v1/me/library/songs', {
    limit: Math.min(maxTracks, 100),
    include: 'catalog',
  })
  if (libraryResp?.data?.data) {
    rawSongs.push(...libraryResp.data.data)
  }

  // Fallback to recently played tracks if library is small
  if (rawSongs.length < 10) {
    try {
      const recentResp = await instance.api.music(
        '/v1/me/recent/played/tracks',
        { limit: 30 },
      )
      if (recentResp?.data?.data) {
        rawSongs.push(...recentResp.data.data)
      }
    } catch {
      // Non-fatal
    }
  }

  const seen = new Set<string>()
  const uniqueRaw = rawSongs.filter((s) => {
    const title = s.attributes?.name
    const artist = s.attributes?.artistName
    if (!title || !artist) return false
    const key = normalizeTrackKey(title, artist)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })

  const tracks: Track[] = []
  let completed = 0
  const total = uniqueRaw.length
  onProgress?.(0, total)

  const BATCH_SIZE = 5
  for (let i = 0; i < uniqueRaw.length; i += BATCH_SIZE) {
    const batch = uniqueRaw.slice(i, i + BATCH_SIZE)
    const resolved = await Promise.all(
      batch.map(async (item): Promise<Track | null> => {
        const title = item.attributes?.name ?? ''
        const artist = item.attributes?.artistName ?? ''
        const album = item.attributes?.albumName ?? ''
        const catalogAttrs = item.relationships?.catalog?.data?.[0]?.attributes

        let previewUrl =
          catalogAttrs?.previews?.[0]?.url ??
          item.attributes?.previews?.[0]?.url ??
          ''
        let artworkUrl = formatAppleArtwork(
          catalogAttrs?.artwork?.url ?? item.attributes?.artwork?.url,
        )

        if (!previewUrl) {
          const fallback = await resolvePreviewUrl(title, artist)
          if (fallback) {
            previewUrl = fallback.previewUrl
            if (!artworkUrl && fallback.artworkUrl) {
              artworkUrl = fallback.artworkUrl
            }
          }
        }

        completed += 1
        onProgress?.(completed, total)

        if (!previewUrl) return null
        return {
          id: `apple-${item.id}`,
          title,
          artist,
          album,
          artworkUrl,
          previewUrl,
          provider: 'apple',
          externalUrl: catalogAttrs?.url ?? item.attributes?.url,
        }
      }),
    )

    for (const t of resolved) {
      if (t) tracks.push(t)
    }
  }

  return tracks
}
