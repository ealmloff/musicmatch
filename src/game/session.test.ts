import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  generateRoomCode,
  parseInvite,
  type P2PMessage,
  type PeerTransport,
} from '../p2p/protocol'
import type { Track } from '../types'
import { Session } from './session'

function endpoint(selfId: string) {
  let receive: (msg: P2PMessage, from: string) => void = () => {}
  let disconnect: (id: string) => void = () => {}
  const sent: { msg: P2PMessage; to?: string }[] = []
  const transport: PeerTransport = {
    mode: 'auto',
    selfId,
    send(msg, to) {
      sent.push({ msg, to })
    },
    onMessage(fn) {
      receive = fn
      return () => {}
    },
    onPeerLeave(fn) {
      disconnect = fn
      return () => {}
    },
    onPeerJoin: () => () => {},
    onError: () => () => {},
    destroy() {},
  }
  return {
    sent,
    transport,
    receive: (msg: P2PMessage, from: string) => receive(msg, from),
    disconnect: (id: string) => disconnect(id),
  }
}
function song(title: string): Track {
  return {
    title,
    artist: 'Artist',
    album: '',
    id: title,
    provider: 'itunes',
    previewUrl: 'https://audio-ssl.itunes.apple.com/demo.m4a',
    artworkUrl: '',
  }
}
const hello = {
  type: 'sync',
  name: 'Guest',
  revision: 0,
  version: 0,
  parts: 0,
} as const
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('window', {
    ...globalThis,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    setInterval,
    setTimeout,
    clearTimeout,
    clearInterval,
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('room sync', () => {
  it('can start with complete tracks while a guest upload is stalled', () => {
    const a = endpoint('host')
    const host = new Session(a.transport, true, 'Host')
    host.profile('Host', [song('ready')])
    a.receive({ ...hello, revision: 1, parts: 1 }, 'guest')
    host.start()
    expect(host.state.round?.totalRounds).toBe(1)
    a.receive(
      { type: 'songs', revision: 1, index: 0, tracks: [song('late')] },
      'guest',
    )
    expect(host.state.players[1].trackCount).toBe(0)
    host.close()
  })
  it('parses a grouped code or pinned invite but not a truncated legacy invite', () => {
    const code = generateRoomCode()
    const host = 'f'.repeat(64)
    expect(parseInvite(code.match(/.{4}/g)!.join(' ').toLowerCase())).toEqual({
      code,
      host: '',
    })
    expect(
      parseInvite('https://example.org/#room=' + code + '&host=' + host),
    ).toEqual({ code, host })
    expect(parseInvite('?room=OLD123')).toBeNull()
    expect(parseInvite('#room=' + code + '&host=abc')).toBeNull()
  })
  it('accepts tracks once, in any order, and never sends the library back to the room', () => {
    const a = endpoint('host')
    const host = new Session(a.transport, true, 'Host')
    a.receive({ ...hello, revision: 10, parts: 2 }, 'guest')
    a.receive(hello, 'other')
    const second: P2PMessage = {
      type: 'songs',
      revision: 10,
      index: 1,
      tracks: [song('second')],
    }
    a.receive(second, 'guest')
    a.receive(second, 'guest')
    expect(host.state.songCount).toBe(0)
    a.receive(
      {
        type: 'songs',
        revision: 10,
        index: 0,
        tracks: [
          song('first'),
          { ...song('bad'), previewUrl: 'http://localhost/' },
        ],
      },
      'guest',
    )
    expect(host.state.songCount).toBe(2)
    expect(JSON.stringify(a.sent)).not.toContain('itunes.apple.com')
    a.receive({ ...hello, revision: 12 }, 'guest')
    a.receive({ ...hello, revision: 10, parts: 2 }, 'guest')
    expect(host.state.songCount).toBe(0)
    expect(host.state.players.every((p) => p.ready)).toBe(true)
    host.close()
  })
  it('recovers dropped snapshots and answers without accepting stale state, fake senders or duplicate scores', () => {
    const a = endpoint('host')
    const b = endpoint('guest')
    const host = new Session(a.transport, true, 'Host')
    const guest = new Session(b.transport, false, 'Guest', 'host')
    a.receive(hello, 'guest')
    host.profile('Host', [song('one'), song('two')])
    const lobby = a.sent.at(-1)!.msg
    host.start()
    const start = host.state
    vi.advanceTimersByTime(1750)
    expect(
      a.sent.filter(({ msg }) => msg.type === 'state' && msg.state === start),
    ).toHaveLength(2)
    const packet = a.sent.at(-1)!
    b.receive(packet.msg, 'imposter')
    expect(guest.state.round).toBeNull()
    b.receive(packet.msg, 'host')
    b.receive(lobby, 'host')
    expect(guest.state.round).toBe(start.round)
    expect(guest.get().localStart).toBe(start.round!.startedAt)
    const [first, second] = start.round!.options
    expect(first.id).not.toContain('correct')
    guest.choose(first.id)
    vi.advanceTimersByTime(1250)
    const guesses = b.sent.filter(({ msg }) => msg.type === 'answer')
    expect(guesses.length).toBeGreaterThan(1)
    expect(guesses.every((g) => g.to === 'host')).toBe(true)
    const guess = guesses[0].msg
    a.receive(guess, 'stranger')
    expect(host.state.answered).toEqual([])
    a.receive(guess, 'guest')
    a.receive({ type: 'answer', round: first.id, choice: second.id }, 'guest')
    host.choose(second.id)
    const result = host.state.reveal!
    expect(result.results.find((r) => r.peerId === 'guest')).toMatchObject({
      choiceId: first.id,
      elapsedMs: 3000,
    })
    a.receive(guess, 'guest')
    expect(host.state.reveal).toBe(result)
    host.next()
    a.receive(guess, 'guest')
    expect(host.state.answered).toEqual([])
    vi.advanceTimersByTime(16000)
    expect(host.state.reveal?.results.every((r) => !r.correct)).toBe(true)
    host.next()
    expect(host.state.final?.standings).toHaveLength(2)
    guest.close()
    host.close()
    expect(vi.getTimerCount()).toBe(0)
  })
  it('accepts a last-second guess in transit but locks the UI at the deadline', () => {
    const a = endpoint('host')
    const b = endpoint('guest')
    const host = new Session(a.transport, true, 'Host')
    const guest = new Session(b.transport, false, 'Guest', 'host')
    a.receive(hello, 'guest')
    host.profile('Host', [song('one')])
    host.start()
    const packet = a.sent.at(-1)!.msg
    vi.advanceTimersByTime(500)
    b.receive(packet, 'host')
    vi.advanceTimersByTime(14400)
    const choice = host.state.round!.options[0].id
    guest.choose(choice)
    const guess = b.sent.at(-1)!.msg
    vi.advanceTimersByTime(500)
    host.choose(choice)
    expect(host.get().selected).toBeNull()
    a.receive(guess, 'guest')
    expect(host.state.answered).toEqual(['guest'])
    vi.advanceTimersByTime(500)
    expect(host.state.reveal).not.toBeNull()
    guest.close()
    host.close()
  })
  it('holds a disconnected player’s seat, rejects late arrivals and restores the current round', () => {
    const a = endpoint('host')
    const host = new Session(a.transport, true, 'Host')
    a.receive(hello, 'guest')
    host.profile('Host', [song('one')])
    host.start()
    a.disconnect('guest')
    a.receive(hello, 'late')
    expect(a.sent.at(-1)).toEqual({ msg: { type: 'busy' }, to: 'late' })
    a.receive(hello, 'guest')
    expect(host.state.players).toHaveLength(2)
    expect(host.state.players[1].connected).toBe(true)
    expect(a.sent.at(-1)).toMatchObject({
      msg: { type: 'state', state: { round: host.state.round } },
      to: 'guest',
    })
    host.close()
  })
})
