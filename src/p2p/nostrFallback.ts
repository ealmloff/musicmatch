import { schnorr } from '@noble/secp256k1'
import type { P2PMessage, RelayHealth } from './protocol'

const FALLBACK_RELAYS = [
  'wss://nos.lol',
  'wss://relay.primal.net',
  'wss://relay.snort.social',
  'wss://nostr.data.haus',
  'wss://relay.ditto.pub',
]

interface NostrEnvelope {
  id: string
  from: string
  to?: string
  kind: 'msg' | 'ping' | 'bye'
  payload?: P2PMessage
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64)
  const buf = new ArrayBuffer(bin.length)
  const out = new Uint8Array(buf)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function topicToKind(topic: string): number {
  let h = 2166136261
  for (let i = 0; i < topic.length; i++) {
    h = Math.imul(h ^ topic.charCodeAt(i), 16777619)
  }
  return ((h >>> 0) % 9000) + 20500
}

async function deriveRoomKey(roomCode: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`songclash-e2e-v1:${roomCode}`),
  )
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ])
}

async function encryptEnvelope(
  key: CryptoKey,
  env: NostrEnvelope,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const plaintext = new TextEncoder().encode(JSON.stringify(env))
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext),
  )
  const combined = new Uint8Array(iv.length + ciphertext.length)
  combined.set(iv, 0)
  combined.set(ciphertext, iv.length)
  return bytesToBase64(combined)
}

async function decryptEnvelope(
  key: CryptoKey,
  b64: string,
): Promise<NostrEnvelope | null> {
  try {
    const combined = base64ToBytes(b64)
    if (combined.length <= 12) return null
    const iv = combined.subarray(0, 12)
    const ciphertext = combined.subarray(12)
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      ciphertext,
    )
    return JSON.parse(new TextDecoder().decode(plaintext)) as NostrEnvelope
  } catch {
    return null
  }
}

export interface NostrRelayMesh {
  send: (msg: P2PMessage, msgId: string, targetPeerId?: string) => void
  onMessage: (
    handler: (msg: P2PMessage, fromPeerId: string, msgId: string) => void,
  ) => () => void
  onPeerSeen: (handler: (peerId: string) => void) => () => void
  onPeerGone: (handler: (peerId: string) => void) => () => void
  getHealth: () => RelayHealth
  destroy: () => void
}

export async function createNostrRelayMesh(
  roomCode: string,
  selfId: string,
): Promise<NostrRelayMesh> {
  const normalized = roomCode.trim().toUpperCase()
  const topic = `songclash-mesh-v1-${normalized}`
  const eventKind = topicToKind(topic)
  const subId = `sc-${selfId.slice(0, 8)}`
  const { secretKey, publicKey } = schnorr.keygen()
  const pubkeyHex = toHex(publicKey)
  const roomKey = await deriveRoomKey(normalized)

  let destroyed = false
  const sockets = new Map<string, WebSocket>()
  const seenEventIds = new Set<string>()
  const peerLastSeen = new Map<string, number>()

  const msgHandlers = new Set<
    (msg: P2PMessage, fromPeerId: string, msgId: string) => void
  >()
  const joinHandlers = new Set<(peerId: string) => void>()
  const leaveHandlers = new Set<(peerId: string) => void>()

  function rememberId(id: string): boolean {
    if (seenEventIds.has(id)) return false
    seenEventIds.add(id)
    if (seenEventIds.size > 600) {
      const first = seenEventIds.values().next().value
      if (first) seenEventIds.delete(first)
    }
    return true
  }

  async function publishEnvelope(env: NostrEnvelope): Promise<void> {
    if (destroyed) return
    const content = await encryptEnvelope(roomKey, env)
    const createdAt = Math.floor(Date.now() / 1000)
    const tags = [['x', topic]]
    const serialized = JSON.stringify([
      0,
      pubkeyHex,
      createdAt,
      eventKind,
      tags,
      content,
    ])
    const idBytes = new Uint8Array(
      await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(serialized),
      ),
    )
    const idHex = toHex(idBytes)
    const sigHex = toHex(await schnorr.signAsync(idBytes, secretKey))
    const frame = JSON.stringify([
      'EVENT',
      {
        id: idHex,
        pubkey: pubkeyHex,
        created_at: createdAt,
        kind: eventKind,
        tags,
        content,
        sig: sigHex,
      },
    ])

    for (const ws of sockets.values()) {
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(frame)
        } catch {
          // Ignore transient socket error
        }
      }
    }
  }

  async function handleIncomingEvent(content: string) {
    if (destroyed) return
    const env = await decryptEnvelope(roomKey, content)
    if (!env || env.from === selfId) return
    if (env.to && env.to !== selfId) return
    if (!rememberId(env.id)) return

    if (env.kind === 'bye') {
      if (peerLastSeen.delete(env.from)) {
        for (const h of leaveHandlers) h(env.from)
      }
      return
    }

    const isNew = !peerLastSeen.has(env.from)
    peerLastSeen.set(env.from, Date.now())
    if (isNew) {
      for (const h of joinHandlers) h(env.from)
    }

    if (env.kind === 'msg' && env.payload) {
      for (const h of msgHandlers) h(env.payload, env.from, env.id)
    }
  }

  function connectRelay(url: string) {
    if (destroyed) return
    try {
      const ws = new WebSocket(url)
      sockets.set(url, ws)

      ws.onopen = () => {
        if (destroyed) {
          ws.close()
          return
        }
        const since = Math.floor(Date.now() / 1000) - 30
        ws.send(
          JSON.stringify([
            'REQ',
            subId,
            { kinds: [eventKind], '#x': [topic], since },
          ]),
        )
        // Announce presence right as relay opens
        void publishEnvelope({
          id: `ping-${selfId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          from: selfId,
          kind: 'ping',
        })
      }

      ws.onmessage = (ev) => {
        if (typeof ev.data !== 'string') return
        try {
          const parsed = JSON.parse(ev.data) as unknown[]
          if (
            Array.isArray(parsed) &&
            parsed[0] === 'EVENT' &&
            typeof parsed[2] === 'object' &&
            parsed[2] !== null
          ) {
            const evt = parsed[2] as { id?: string; content?: string }
            if (evt.id && evt.content && rememberId(`evt:${evt.id}`)) {
              void handleIncomingEvent(evt.content)
            }
          }
        } catch {
          // Ignore malformed relay frames
        }
      }

      ws.onclose = () => {
        if (!destroyed) {
          window.setTimeout(() => connectRelay(url), 4000)
        }
      }
    } catch {
      // Ignore invalid relay URL / blocked WS
    }
  }

  for (const url of FALLBACK_RELAYS) {
    connectRelay(url)
  }

  // Heartbeat every 10s + prune stale peers after 32s
  const heartbeatId = window.setInterval(() => {
    if (destroyed) return
    void publishEnvelope({
      id: `ping-${selfId}-${Date.now()}`,
      from: selfId,
      kind: 'ping',
    })
    const cutoff = Date.now() - 32_000
    for (const [peerId, last] of peerLastSeen.entries()) {
      if (last < cutoff) {
        peerLastSeen.delete(peerId)
        for (const h of leaveHandlers) h(peerId)
      }
    }
  }, 10_000)

  const onBeforeUnload = () => {
    void publishEnvelope({
      id: `bye-${selfId}-${Date.now()}`,
      from: selfId,
      kind: 'bye',
    })
  }
  window.addEventListener('beforeunload', onBeforeUnload)

  return {
    send(msg: P2PMessage, msgId: string, targetPeerId?: string) {
      // Keep TRACK_POOL payloads compact for public relays
      const safeMsg: P2PMessage =
        msg.type === 'TRACK_POOL' && msg.tracks.length > 40
          ? { ...msg, tracks: msg.tracks.slice(0, 40) }
          : msg

      void publishEnvelope({
        id: msgId,
        from: selfId,
        to: targetPeerId,
        kind: 'msg',
        payload: safeMsg,
      })
    },
    onMessage(handler) {
      msgHandlers.add(handler)
      return () => msgHandlers.delete(handler)
    },
    onPeerSeen(handler) {
      joinHandlers.add(handler)
      return () => joinHandlers.delete(handler)
    },
    onPeerGone(handler) {
      leaveHandlers.add(handler)
      return () => leaveHandlers.delete(handler)
    },
    getHealth(): RelayHealth {
      let open = 0
      for (const ws of sockets.values()) {
        if (ws.readyState === WebSocket.OPEN) open += 1
      }
      return { open, total: FALLBACK_RELAYS.length }
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      window.clearInterval(heartbeatId)
      window.removeEventListener('beforeunload', onBeforeUnload)
      void publishEnvelope({
        id: `bye-${selfId}-${Date.now()}`,
        from: selfId,
        kind: 'bye',
      })
      window.setTimeout(() => {
        for (const ws of sockets.values()) {
          try {
            ws.close()
          } catch {
            // Ignore
          }
        }
        sockets.clear()
      }, 150)
    },
  }
}
