import { describe, expect, it } from 'vitest'
import {
  parseApplePlaylistMarkdown,
  parsePlainTextOrCsv,
  parseSpotifyEmbedMarkdown,
} from './linkImporter'

describe('linkImporter parsers (zero API key)', () => {
  it('parses Spotify embed markdown track lists including explicit badges', () => {
    const md = `
1.   ### Blinding Lights

#### The Weeknd

03:20

2.   ### VOGUE (feat. Tame Impala)

#### E Don Toliver,Tame Impala

03:07
`
    const parsed = parseSpotifyEmbedMarkdown(md)
    expect(parsed).toEqual([
      { title: 'Blinding Lights', artist: 'The Weeknd', provider: 'spotify' },
      {
        title: 'VOGUE (feat. Tame Impala)',
        artist: 'Don Toliver,Tame Impala',
        provider: 'spotify',
      },
    ])
  })

  it('extracts Apple Music song IDs from playlist markdown', () => {
    const md = `
[All I Want for Christmas Is You](https://music.apple.com/us/song/all-i-want-for-christmas-is-you/585972803)
[Housewife](https://music.apple.com/us/song/housewife/6822497774)
`
    const { songIds } = parseApplePlaylistMarkdown(md)
    expect(songIds).toEqual(['585972803', '6822497774'])
  })

  it('parses Exportify CSV and plain Song - Artist text', () => {
    const csv = `Track URI,Track Name,Artist Name(s)\nspotify:track:1,"Cruel Summer","Taylor Swift"\nspotify:track:2,"Redbone","Childish Gambino"`
    expect(parsePlainTextOrCsv(csv)).toEqual([
      { title: 'Cruel Summer', artist: 'Taylor Swift', provider: 'spotify' },
      { title: 'Redbone', artist: 'Childish Gambino', provider: 'spotify' },
    ])

    const text = `Dreams - Fleetwood Mac\nMr. Brightside — The Killers`
    expect(parsePlainTextOrCsv(text)).toEqual([
      { title: 'Dreams', artist: 'Fleetwood Mac', provider: 'itunes' },
      { title: 'Mr. Brightside', artist: 'The Killers', provider: 'itunes' },
    ])
  })
})
