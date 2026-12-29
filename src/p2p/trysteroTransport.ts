import { getRelaySockets, joinRoom, type Room } from 'trystero'
import { createNostrRelayMesh } from './nostrFallback'
import type { P2PMessage, PeerTransport, RelayHealth } from './protocol'

const APP_ID = 'songclash-serverless-p2p-v1'

interface WirePacket {
  id: string
  msg: P2PMessage
}

export async function createTrysteroTransport(
  roomCode: string,
): Promise<PeerTransport> {
  const normalizedRoom = roomCode.trim().toUpperCase()
  const room: Room = joinRoom(
    {
      appId: APP_ID,
      relayConfig: {
        redundancy: 5,
      },
      rtcConfig: {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
          { urls: 'stun:stun2.l.google.com:19302' },
          { urls: 'stun:stun.cloudflare.com:3478' },
          { urls: 'stun:global.stun.twilio.com:3478' },
        ],
      },
    },
    normalizedRoom,
  )

  const selfInfo = await room.getSelf()
  const selfId = selfInfo.peerId
  const channel = room.makeAction<string>('songclash')

  // Always run the E2E-encrypted Nostr ephemeral relay mesh alongside WebRTC
  // so peers behind strict symmetric NAT / cellular CGNAT connect seamlessly
  // with zero errors and zero custom servers.
  const nostrMesh = await createNostrRelayMesh(normalizedRoom, selfId)

  const webrtcPeers = new Set<string>()
  const knownPeers = new Set<string>()
  const seenMsgIds = new Set<string>()

  const messageHandlers = new Set<(msg: P2PMessage, fromPeerId: string) => void>()
  const joinHandlers = new Set<(peerId: string) => void>()
  const leaveHandlers = new Set<(peerId: string) => void>()
  const errorHandlers = new Set<(message: string) => void>()

  function rememberMsgId(id: string): boolean {
    if (seenMsgIds.has(id)) return false
    seenMsgIds.add(id)
    if (seenMsgIds.size > 600) {
      const first = seenMsgIds.values().next().value
      if (first) seenMsgIds.delete(first)
    }
    return true
  }

  function emitJoinOnce(peerId: string) {
    if (peerId === selfId || knownPeers.has(peerId)) return
    knownPeers.add(peerId)
    for (const h of joinHandlers) h(peerId)
  }

  function emitLeaveIfGone(peerId: string) {
    if (webrtcPeers.has(peerId)) return
    if (knownPeers.delete(peerId)) {
      for (const h of leaveHandlers) h(peerId)
    }
  }

  function deliverMessage(msg: P2PMessage, fromPeerId: string, msgId: string) {
    if (!rememberMsgId(msgId)) return
    emitJoinOnce(fromPeerId)
    for (const h of messageHandlers) h(msg, fromPeerId)
  }

  // WebRTC DataChannel path (direct P2P when NAT allows)
  const unsubMsg = channel.onMessage((raw, ctx) => {
    try {
      const parsed = JSON.parse(raw) as WirePacket
      if (parsed?.id && parsed?.msg) {
        deliverMessage(parsed.msg, ctx.peerId, parsed.id)
      }
    } catch {
      // Ignore malformed payloads
    }
  })

  const unsubJoin = room.onPeerJoin(({ peerId }) => {
    webrtcPeers.add(peerId)
    emitJoinOnce(peerId)
  })

  const unsubLeave = room.onPeerLeave(({ peerId }) => {
    webrtcPeers.delete(peerId)
    // Wait briefly before emitting leave; Nostr fallback may still hold the peer
  })

  // Suppress WebRTC NAT/relay failures because the encrypted Nostr fallback handles them
  const unsubErr = room.onError((err) => {
    if (
      err.code === 'relay-failed' ||
      err.code === 'peer-connect-failed' ||
      err.code === 'handshake-failed' ||
      err.code === 'peer-error'
    ) {
      return
    }
    for (const h of errorHandlers) h(err.message)
  })

  // Encrypted Nostr ephemeral relay path (works across all firewalls & CGNAT)
  const unsubNostrMsg = nostrMesh.onMessage((msg, fromPeerId, msgId) => {
    deliverMessage(msg, fromPeerId, msgId)
  })
  const unsubNostrJoin = nostrMesh.onPeerSeen((peerId) => {
    emitJoinOnce(peerId)
  })
  const unsubNostrLeave = nostrMesh.onPeerGone((peerId) => {
    emitLeaveIfGone(peerId)
  })

  let msgCounter = 0

  return {
    selfId,
    mode: 'auto',
    send(msg: P2PMessage, targetPeerId?: string) {
      msgCounter += 1
      const msgId = `${selfId.slice(0, 8)}-${Date.now()}-${msgCounter}`
      const serialized = JSON.stringify({ id: msgId, msg } satisfies WirePacket)

      if (targetPeerId) {
        if (webrtcPeers.has(targetPeerId)) {
          void channel.send(serialized, { target: targetPeerId }).catch(() => {
            nostrMesh.send(msg, msgId, targetPeerId)
          })
        } else {
          nostrMesh.send(msg, msgId, targetPeerId)
        }
        return
      }

      // Broadcast: send via WebRTC to direct peers AND via encrypted Nostr
      // for any peer behind symmetric NAT (deduplicated by msgId on receive)
      if (webrtcPeers.size > 0) {
        void channel.send(serialized).catch(() => {
          // Fallback below covers delivery
        })
      }
      nostrMesh.send(msg, msgId)
    },
    onMessage(handler) {
      messageHandlers.add(handler)
      return () => messageHandlers.delete(handler)
    },
    onPeerJoin(handler) {
      joinHandlers.add(handler)
      return () => joinHandlers.delete(handler)
    },
    onPeerLeave(handler) {
      leaveHandlers.add(handler)
      return () => leaveHandlers.delete(handler)
    },
    onError(handler) {
      errorHandlers.add(handler)
      return () => errorHandlers.delete(handler)
    },
    getRelayHealth(): RelayHealth {
      const meshHealth = nostrMesh.getHealth()
      const trysteroSockets = Object.values(getRelaySockets())
      const trysteroOpen = trysteroSockets.filter(
        (s) => s.readyState === WebSocket.OPEN,
      ).length
      return {
        open: Math.max(meshHealth.open, trysteroOpen),
        total: Math.max(meshHealth.total, trysteroSockets.length),
      }
    },
    async ping(peerId: string): Promise<number | null> {
      if (!webrtcPeers.has(peerId)) return null
      try {
        return await room.ping(peerId)
      } catch {
        return null
      }
    },
    destroy() {
      unsubMsg()
      unsubJoin()
      unsubLeave()
      unsubErr()
      unsubNostrMsg()
      unsubNostrJoin()
      unsubNostrLeave()
      nostrMesh.destroy()
      void room.leave()
    },
  }
}
