import type { Track } from '../types'
import { normalizeTrackKey, resolvePreviewUrl } from './itunes'

const STORAGE_CLIENT_ID = 'songclash_spotify_client_id'
const STORAGE_VERIFIER = 'songclash_spotify_verifier'
const STORAGE_TOKEN = 'songclash_spotify_token'
const STORAGE_TOKEN_EXP = 'songclash_spotify_token_exp'
const STORAGE_RETURN_ROOM = 'songclash_spotify_return_room'

const SCOPES = 'user-library-read user-top-read user-read-private'

export function getSpotifyRedirectUri(): string {
  return `${window.location.origin}${window.location.pathname}`
}

export function getSavedSpotifyClientId(): string {
  return (
    localStorage.getItem(STORAGE_CLIENT_ID) ??
    (import.meta.env.VITE_SPOTIFY_CLIENT_ID as string | undefined) ??
    ''
  )
}

export function saveSpotifyClientId(clientId: string): void {
  localStorage.setItem(STORAGE_CLIENT_ID, clientId.trim())
}

export function getStoredSpotifyToken(): string | null {
  const token = localStorage.getItem(STORAGE_TOKEN)
  const exp = Number(localStorage.getItem(STORAGE_TOKEN_EXP) ?? '0')
  if (!token || Date.now() >= exp - 30_000) return null
  return token
}

export function clearSpotifyAuth(): void {
  localStorage.removeItem(STORAGE_TOKEN)
  localStorage.removeItem(STORAGE_TOKEN_EXP)
  localStorage.removeItem(STORAGE_VERIFIER)
}

function generateRandomString(length: number): string {
  const chars =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~'
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => chars[b % chars.length]).join('')
}

async function sha256Base64Url(input: string): Promise<string> {
  const data = new TextEncoder().encode(input)
  const digest = await crypto.subtle.digest('SHA-256', data)
  const bytes = new Uint8Array(digest)
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function startSpotifyAuth(
  clientId: string,
  roomCode?: string,
): Promise<void> {
  const cleanId = clientId.trim()
  if (!cleanId) {
    throw new Error('Please enter a Spotify Client ID first.')
  }
  saveSpotifyClientId(cleanId)
  if (roomCode) {
    sessionStorage.setItem(STORAGE_RETURN_ROOM, roomCode)
  }

  const verifier = generateRandomString(64)
  localStorage.setItem(STORAGE_VERIFIER, verifier)
  const challenge = await sha256Base64Url(verifier)

  const params = new URLSearchParams({
    client_id: cleanId,
    response_type: 'code',
    redirect_uri: getSpotifyRedirectUri(),
    code_challenge_method: 'S256',
    code_challenge: challenge,
    scope: SCOPES,
    state: 'songclash_spotify',
  })

  window.location.href = `https://accounts.spotify.com/authorize?${params.toString()}`
}

export async function handleSpotifyCallback(): Promise<{
  token: string | null
  returnRoom: string | null
  error?: string
}> {
  const url = new URL(window.location.href)
  const state = url.searchParams.get('state')
  const code = url.searchParams.get('code')
  const error = url.searchParams.get('error')

  if (state !== 'songclash_spotify') {
    return { token: null, returnRoom: null }
  }

  // Clean query params from address bar
  url.searchParams.delete('code')
  url.searchParams.delete('state')
  url.searchParams.delete('error')
  window.history.replaceState({}, '', url.toString())

  const returnRoom = sessionStorage.getItem(STORAGE_RETURN_ROOM)
  sessionStorage.removeItem(STORAGE_RETURN_ROOM)

  if (error) {
    return { token: null, returnRoom, error: `Spotify auth denied: ${error}` }
  }

  if (!code) {
    return { token: null, returnRoom }
  }

  const clientId = getSavedSpotifyClientId()
  const verifier = localStorage.getItem(STORAGE_VERIFIER)
  if (!clientId || !verifier) {
    return {
      token: null,
      returnRoom,
      error: 'Missing Spotify PKCE verifier. Please try connecting again.',
    }
  }

  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: 'authorization_code',
    code,
    redirect_uri: getSpotifyRedirectUri(),
    code_verifier: verifier,
  })

  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  })

  if (!res.ok) {
    const errText = await res.text()
    return {
      token: null,
      returnRoom,
      error: `Spotify token exchange failed (${res.status}): ${errText}`,
    }
  }

  const data = (await res.json()) as {
    access_token: string
    expires_in: number
  }
  localStorage.setItem(STORAGE_TOKEN, data.access_token)
  localStorage.setItem(
    STORAGE_TOKEN_EXP,
    String(Date.now() + data.expires_in * 1000),
  )
  localStorage.removeItem(STORAGE_VERIFIER)

  return { token: data.access_token, returnRoom }
}

interface SpotifyApiTrack {
  id: string
  name: string
  preview_url: string | null
  external_urls?: { spotify?: string }
  artists: Array<{ name: string }>
  album: {
    name: string
    images: Array<{ url: string }>
  }
}

export async function fetchSpotifyLikedSongs(
  token: string,
  maxTracks = 50,
  onProgress?: (done: number, total: number) => void,
): Promise<{ displayName: string | null; tracks: Track[] }> {
  const headers = { Authorization: `Bearer ${token}` }

  let displayName: string | null = null
  try {
    const meRes = await fetch('https://api.spotify.com/v1/me', { headers })
    if (meRes.ok) {
      const me = (await meRes.json()) as { display_name?: string }
      displayName = me.display_name ?? null
    }
  } catch {
    // Non-fatal
  }

  const rawTracks: SpotifyApiTrack[] = []

  // Fetch Saved / Liked Songs
  const likedRes = await fetch(
    `https://api.spotify.com/v1/me/tracks?limit=${Math.min(maxTracks, 50)}`,
    { headers },
  )
  if (likedRes.status === 401) {
    clearSpotifyAuth()
    throw new Error('Spotify session expired. Please reconnect.')
  }
  if (likedRes.ok) {
    const data = (await likedRes.json()) as {
      items: Array<{ track: SpotifyApiTrack | null }>
    }
    for (const item of data.items) {
      if (item.track) rawTracks.push(item.track)
    }
  }

  // Fallback to Top Tracks if Liked Songs has few items
  if (rawTracks.length < 10) {
    const topRes = await fetch(
      `https://api.spotify.com/v1/me/top/tracks?limit=${Math.min(maxTracks, 50)}`,
      { headers },
    )
    if (topRes.ok) {
      const data = (await topRes.json()) as { items: SpotifyApiTrack[] }
      rawTracks.push(...data.items)
    }
  }

  // Deduplicate and resolve missing preview URLs via iTunes Search API
  const seen = new Set<string>()
  const uniqueRaw = rawTracks.filter((t) => {
    const artist = t.artists.map((a) => a.name).join(', ')
    const key = normalizeTrackKey(t.name, artist)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })

  const tracks: Track[] = []
  let completed = 0
  const total = uniqueRaw.length
  onProgress?.(0, total)

  // Process in batches of 5 to avoid flooding iTunes Search API
  const BATCH_SIZE = 5
  for (let i = 0; i < uniqueRaw.length; i += BATCH_SIZE) {
    const batch = uniqueRaw.slice(i, i + BATCH_SIZE)
    const resolved = await Promise.all(
      batch.map(async (item): Promise<Track | null> => {
        const artist = item.artists.map((a) => a.name).join(', ')
        let previewUrl = item.preview_url
        let artworkUrl = item.album.images[0]?.url ?? ''

        if (!previewUrl) {
          const fallback = await resolvePreviewUrl(item.name, item.artists[0]?.name ?? artist)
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
          id: `spotify-${item.id}`,
          title: item.name,
          artist,
          album: item.album.name,
          artworkUrl,
          previewUrl,
          provider: 'spotify',
          externalUrl: item.external_urls?.spotify,
        }
      }),
    )

    for (const t of resolved) {
      if (t) tracks.push(t)
    }
  }

  return { displayName, tracks }
}
