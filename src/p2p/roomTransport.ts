import {
  finalizeEvent,
  getPublicKey,
  verifyEvent,
  type Event,
} from 'nostr-tools/pure'
import { decrypt, encrypt, getConversationKey } from 'nostr-tools/nip44'
import {
  createManualWebRtcController,
  type ManualWebRtcController,
} from './manualWebRtcTransport'
import type { P2PMessage, PeerTransport } from './protocol'

const relays = [
  'wss://nos.lol',
  'wss://relay.primal.net',
  'wss://relay.snort.social',
  'wss://nostr.data.haus',
]
const kind = 24562 // NIP-01 ephemeral event
type Packet =
  | P2PMessage
  | { type: 'offer' | 'accept'; signal: string; attempt: string }
  | { type: 'find' | 'welcome' }
type Link = {
  rtc: ManualWebRtcController
  attempt: string
  created: number
  direct: boolean
}

async function digest(s: string) {
  return new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)),
  )
}

export async function createRoomTransport(
  code: string,
  secret: Uint8Array,
  hostId: string,
): Promise<PeerTransport> {
  const selfId = getPublicKey(secret)
  const hosting = selfId === hostId
  if (hostId && !hosting) getConversationKey(secret, hostId)
  const topic = Array.from(await digest(`songclash:v2:topic:${code}`), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
  const discoveryKey = await digest(`songclash:v2:find:${code}`)
  const sockets = new Map<string, WebSocket>()
  const timers = new Set<number>()
  const links = new Map<string, Link>()
  const seen = new Set<string>()
  const lastSeen = new Map<string, number>()
  const messages = new Set<(msg: P2PMessage, id: string) => void>()
  const joined = new Set<(id: string) => void>()
  const left = new Set<(id: string) => void>()
  let destroyed = false

  function relay(packet: Packet, to: string) {
    if (destroyed || ![...sockets.values()].some((ws) => ws.readyState === 1))
      return
    const key = to ? getConversationKey(secret, to) : discoveryKey
    const content = encrypt(JSON.stringify({ code, from: selfId, packet }), key)
    const event = finalizeEvent(
      {
        kind,
        created_at: Math.floor(Date.now() / 1000),
        tags: [
          ['x', topic],
          ['p', to || topic],
        ],
        content,
      },
      secret,
    )
    const frame = JSON.stringify(['EVENT', event])
    for (const ws of sockets.values()) if (ws.readyState === 1) ws.send(frame)
  }

  function disconnect(id: string) {
    links.get(id)?.rtc.transport.destroy()
    links.delete(id)
  }

  function signal(id: string, attempt: string, offer?: string) {
    if (typeof RTCPeerConnection === 'undefined') return
    disconnect(id)
    const rtc = createManualWebRtcController(selfId, id)
    const link: Link = { rtc, attempt, direct: false, created: Date.now() }
    links.set(id, link)
    rtc.transport.onMessage((msg) => deliver(msg, id))
    rtc.transport.onPeerJoin(() => {
      link.direct = true
    })
    rtc.transport.onPeerLeave(() => {
      link.direct = false
    })
    rtc.transport.onError(() => {
      link.direct = false
    })
    const result = offer
      ? rtc.acceptOfferAndCreateAnswer(offer)
      : rtc.createOffer()
    void result
      .then((signal) => {
        if (links.get(id) === link)
          relay({ type: offer ? 'accept' : 'offer', signal, attempt }, id)
      })
      .catch(() => {
        if (links.get(id) === link) disconnect(id)
      })
  }

  function deliver(msg: P2PMessage, id: string) {
    if (destroyed || !msg || (!hosting && id !== hostId)) return
    lastSeen.set(id, Date.now())
    for (const fn of messages) fn(msg, id)
    if (msg.type === 'leave') {
      lastSeen.delete(id)
      disconnect(id)
    }
  }

  function receive(event: Event) {
    if (
      destroyed ||
      event.kind !== kind ||
      seen.has(event.id) ||
      event.pubkey === selfId ||
      Math.abs(Date.now() / 1000 - event.created_at) > 90 ||
      event.content.length > 90000 ||
      event.tags[0]?.[1] !== topic
    )
      return
    const from = event.pubkey
    if (!hosting && hostId && from !== hostId) return
    const to = event.tags[1]?.[1]
    const finding = to === topic && hosting
    if ((!finding && to !== selfId) || !verifyEvent(event)) return
    seen.add(event.id)
    if (seen.size > 512) seen.delete(seen.values().next().value!)
    const key = finding ? discoveryKey : getConversationKey(secret, from)
    const envelope = JSON.parse(decrypt(event.content, key))
    if (envelope.code !== code || envelope.from !== from) return
    const packet: Packet = envelope.packet
    if (finding) {
      if (packet.type === 'find') relay({ type: 'welcome' }, from)
      return
    }
    if (packet.type === 'welcome' && !hosting && !hostId) {
      hostId = from
      for (const fn of joined) fn(from)
    }
    const link = links.get(from)
    switch (packet.type) {
      case 'welcome':
      case 'find':
        return
      case 'offer':
        if (!hosting && hostId === from && packet.signal && !link?.direct)
          signal(from, packet.attempt, packet.signal)
        return
      case 'accept':
        if (hosting && link && !link.direct && link.attempt === packet.attempt)
          void link.rtc.acceptAnswer(packet.signal).catch(() => {
            link.direct = false
          })
        return
      default:
        if (
          packet.type === 'sync' &&
          link?.direct &&
          Date.now() - link.created > 9000
        )
          disconnect(from)
        deliver(packet, from)
    }
  }

  function connect(url: string) {
    if (destroyed) return
    const ws = new WebSocket(url)
    sockets.set(url, ws)
    ws.onopen = () => {
      ws.send(
        JSON.stringify([
          'REQ',
          'room',
          { kinds: [kind], '#x': [topic], limit: 0 },
        ]),
      )
      if (!hosting && !hostId) relay({ type: 'find' }, '')
      else if (!hosting) for (const fn of joined) fn(hostId)
    }
    ws.onmessage = (e) => {
      try {
        const [type, sub, event] = JSON.parse(e.data)
        if (type === 'EVENT' && sub === 'room') receive(event)
        if (type === 'CLOSED' && sub === 'room') ws.close()
      } catch {
        /* Ignore malformed or unauthenticated public events. */
      }
    }
    ws.onclose = () => {
      if (destroyed || sockets.get(url) !== ws) return
      const timer = window.setTimeout(() => {
        timers.delete(timer)
        if (sockets.get(url) === ws) connect(url)
      }, 4000)
      timers.add(timer)
    }
  }

  function retry() {
    for (const socket of sockets.values()) socket.close()
    for (const url of relays) connect(url)
  }
  retry()
  const sweep = window.setInterval(() => {
    for (const [id, when] of lastSeen) {
      if (Date.now() - when > 9000) disconnect(id)
      if (Date.now() - when > 16500) {
        lastSeen.delete(id)
        for (const fn of left) fn(id)
      }
    }
  }, 1500)
  return {
    selfId,
    mode: 'auto',
    onMessage(fn) {
      messages.add(fn)
      return () => messages.delete(fn)
    },
    onPeerJoin(fn) {
      joined.add(fn)
      return () => joined.delete(fn)
    },
    onPeerLeave(fn) {
      left.add(fn)
      return () => left.delete(fn)
    },
    onError() {
      return () => {}
    },
    online: () => [...sockets.values()].some((ws) => ws.readyState === 1),
    route: (id) => (links.get(id)?.direct ? 'direct' : 'relay'),
    retry,
    send(msg, target) {
      if (!hosting && !hostId) return relay({ type: 'find' }, '')
      const ids = hosting
        ? target
          ? [target]
          : [...lastSeen.keys()]
        : [hostId]
      for (const id of ids) {
        const link = links.get(id)
        if (link?.direct) {
          try {
            link.rtc.transport.send(msg, id)
            continue
          } catch {
            disconnect(id)
          }
        }
        relay(msg, id)
        // Only admitted peers receive state or a pong. Never negotiate on a raw join request.
        if (
          hosting &&
          (msg.type === 'state' || msg.type === 'pong') &&
          (!link || Date.now() - link.created > 30000)
        )
          signal(id, crypto.randomUUID())
      }
    },
    destroy() {
      destroyed = true
      window.clearInterval(sweep)
      timers.forEach((id) => window.clearTimeout(id))
      for (const id of links.keys()) disconnect(id)
      for (const ws of sockets.values()) ws.close()
    },
  }
}
