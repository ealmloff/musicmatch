import {
  generateLocalPeerId,
  type P2PMessage,
  type PeerTransport,
} from './protocol'

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
]

function encodeSignal(payload: {
  peerId: string
  sdp: RTCSessionDescriptionInit
}): string {
  const json = JSON.stringify(payload)
  const bytes = new TextEncoder().encode(json)
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary)
}

function decodeSignal(code: string): {
  peerId: string
  sdp: RTCSessionDescriptionInit
} {
  const binary = atob(code.trim())
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  const json = new TextDecoder().decode(bytes)
  return JSON.parse(json) as {
    peerId: string
    sdp: RTCSessionDescriptionInit
  }
}

function waitForIceGathering(
  pc: RTCPeerConnection,
  timeoutMs = 3500,
): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve()
  return new Promise((resolve) => {
    const timer = window.setTimeout(resolve, timeoutMs)
    const onState = () => {
      if (pc.iceGatheringState === 'complete') {
        window.clearTimeout(timer)
        pc.removeEventListener('icegatheringstatechange', onState)
        resolve()
      }
    }
    pc.addEventListener('icegatheringstatechange', onState)
  })
}

export interface ManualWebRtcController {
  transport: PeerTransport
  createOffer: () => Promise<string>
  acceptOfferAndCreateAnswer: (offerCode: string) => Promise<string>
  acceptAnswer: (answerCode: string) => Promise<void>
}

export function createManualWebRtcController(
  selfId = generateLocalPeerId(),
  expectedPeer?: string,
): ManualWebRtcController {
  const peers = new Map<
    string,
    { pc: RTCPeerConnection; dc: RTCDataChannel | null }
  >()
  let pendingHostPc: RTCPeerConnection | null = null
  let pendingHostDc: RTCDataChannel | null = null
  let destroyed = false

  function checkPeer(id: string) {
    if (
      destroyed ||
      typeof id !== 'string' ||
      !/^[a-f0-9]{16,64}$/.test(id) ||
      id === selfId ||
      peers.get(id)?.dc?.readyState === 'open' ||
      (expectedPeer && id !== expectedPeer)
    ) {
      throw new Error('Invalid or expired pairing.')
    }
  }

  const messageHandlers = new Set<
    (msg: P2PMessage, fromPeerId: string) => void
  >()
  const joinHandlers = new Set<(peerId: string) => void>()
  const leaveHandlers = new Set<(peerId: string) => void>()
  const errorHandlers = new Set<(message: string) => void>()

  function wireDataChannel(dc: RTCDataChannel, remotePeerId: string) {
    dc.onopen = () => {
      if (peers.get(remotePeerId)?.dc !== dc) return
      for (const h of joinHandlers) h(remotePeerId)
    }
    dc.onclose = () => {
      if (peers.get(remotePeerId)?.dc !== dc) return
      peers.delete(remotePeerId)
      for (const h of leaveHandlers) h(remotePeerId)
    }
    dc.onerror = () => {
      if (peers.get(remotePeerId)?.dc !== dc) return
      for (const h of errorHandlers) {
        h(`WebRTC data channel error with peer ${remotePeerId.slice(0, 6)}`)
      }
    }
    dc.onmessage = (ev) => {
      if (peers.get(remotePeerId)?.dc !== dc || typeof ev.data !== 'string')
        return
      try {
        const parsed = JSON.parse(ev.data) as P2PMessage
        for (const h of messageHandlers) h(parsed, remotePeerId)
      } catch {
        // Ignore malformed
      }
    }
  }

  async function createOffer(): Promise<string> {
    pendingHostPc?.close()
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS })
    const dc = pc.createDataChannel('songclash', { ordered: true })
    pendingHostPc = pc
    pendingHostDc = dc

    const offer = await pc.createOffer()
    await pc.setLocalDescription(offer)
    await waitForIceGathering(pc)

    if (!pc.localDescription) {
      throw new Error('Failed to generate WebRTC offer')
    }
    return encodeSignal({ peerId: selfId, sdp: pc.localDescription })
  }

  async function acceptAnswer(answerCode: string): Promise<void> {
    if (!pendingHostPc || !pendingHostDc) {
      throw new Error('No pending offer. Generate an Offer code first.')
    }
    const { peerId: remotePeerId, sdp } = decodeSignal(answerCode)
    checkPeer(remotePeerId)
    const pc = pendingHostPc
    const dc = pendingHostDc
    pendingHostPc = null
    pendingHostDc = null

    peers.get(remotePeerId)?.pc.close()
    peers.set(remotePeerId, { pc, dc })
    wireDataChannel(dc, remotePeerId)
    await pc.setRemoteDescription(sdp)
  }

  async function acceptOfferAndCreateAnswer(
    offerCode: string,
  ): Promise<string> {
    const { peerId: remotePeerId, sdp } = decodeSignal(offerCode)
    checkPeer(remotePeerId)
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS })
    peers.get(remotePeerId)?.pc.close()
    peers.set(remotePeerId, { pc, dc: null })

    pc.ondatachannel = (event) => {
      const entry = peers.get(remotePeerId)
      if (entry?.pc !== pc || entry.dc) return event.channel.close()
      entry.dc = event.channel
      wireDataChannel(event.channel, remotePeerId)
    }

    await pc.setRemoteDescription(sdp)
    const answer = await pc.createAnswer()
    await pc.setLocalDescription(answer)
    await waitForIceGathering(pc)

    if (!pc.localDescription || peers.get(remotePeerId)?.pc !== pc) {
      throw new Error('Failed to generate WebRTC answer')
    }
    return encodeSignal({ peerId: selfId, sdp: pc.localDescription })
  }

  const transport: PeerTransport = {
    selfId,
    mode: 'manual',
    send(msg: P2PMessage, targetPeerId?: string) {
      const raw = JSON.stringify(msg)
      if (targetPeerId) {
        const dc = peers.get(targetPeerId)?.dc
        if (dc && dc.readyState === 'open') dc.send(raw)
        return
      }
      for (const { dc } of peers.values()) {
        if (dc && dc.readyState === 'open') dc.send(raw)
      }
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
      destroyed = true
      messageHandlers.clear()
      joinHandlers.clear()
      leaveHandlers.clear()
      pendingHostPc?.close()
      pendingHostPc = null
      pendingHostDc = null
      for (const { pc, dc } of peers.values()) {
        dc?.close()
        pc.close()
      }
      peers.clear()
    },
  }

  return {
    transport,
    createOffer,
    acceptOfferAndCreateAnswer,
    acceptAnswer,
  }
}
