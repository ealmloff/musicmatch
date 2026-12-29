import { joinRoom, type Room } from 'trystero'
import type { P2PMessage, PeerTransport } from './protocol'

const APP_ID = 'songclash-serverless-p2p-v1'

export async function createTrysteroTransport(
  roomCode: string,
): Promise<PeerTransport> {
  const normalizedRoom = roomCode.trim().toUpperCase()
  const room: Room = joinRoom(
    {
      appId: APP_ID,
      rtcConfig: {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
          { urls: 'stun:stun.cloudflare.com:3478' },
        ],
      },
    },
    normalizedRoom,
  )

  const selfInfo = await room.getSelf()
  const channel = room.makeAction<string>('songclash')

  const messageHandlers = new Set<(msg: P2PMessage, fromPeerId: string) => void>()
  const joinHandlers = new Set<(peerId: string) => void>()
  const leaveHandlers = new Set<(peerId: string) => void>()
  const errorHandlers = new Set<(message: string) => void>()

  const unsubMsg = channel.onMessage((raw, ctx) => {
    try {
      const parsed = JSON.parse(raw) as P2PMessage
      for (const h of messageHandlers) {
        h(parsed, ctx.peerId)
      }
    } catch {
      // Ignore malformed payloads
    }
  })

  const unsubJoin = room.onPeerJoin(({ peerId }) => {
    for (const h of joinHandlers) h(peerId)
  })

  const unsubLeave = room.onPeerLeave(({ peerId }) => {
    for (const h of leaveHandlers) h(peerId)
  })

  const unsubErr = room.onError((err) => {
    for (const h of errorHandlers) h(err.message)
  })

  return {
    selfId: selfInfo.peerId,
    mode: 'auto',
    send(msg: P2PMessage, targetPeerId?: string) {
      const serialized = JSON.stringify(msg)
      void channel
        .send(serialized, targetPeerId ? { target: targetPeerId } : undefined)
        .catch(() => {
          // Peer may have disconnected mid-send
        })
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
    destroy() {
      unsubMsg()
      unsubJoin()
      unsubLeave()
      unsubErr()
      void room.leave()
    },
  }
}
