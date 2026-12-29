import {
  ChevronDown,
  ChevronUp,
  Disc3,
  Globe,
  Link2,
  Loader2,
  Music,
  Radio,
  Sparkles,
  Users,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { GameOverView } from './components/GameOverView'
import { LobbyView } from './components/LobbyView'
import { ManualWebRtcModal } from './components/ManualWebRtcModal'
import { MusicLibraryPanel } from './components/MusicLibraryPanel'
import { RoundView } from './components/RoundView'
import {
  buildGameOverPayload,
  buildMatchRounds,
  evaluateRoundAnswers,
  type PlannedRound,
  type PlayerMatchStats,
} from './game/gameEngine'
import {
  createManualWebRtcController,
  type ManualWebRtcController,
} from './p2p/manualWebRtcTransport'
import {
  generateRoomCode,
  type P2PMessage,
  type PeerTransport,
  type RelayHealth,
} from './p2p/protocol'
import { createTrysteroTransport } from './p2p/trysteroTransport'
import { normalizeTrackKey } from './services/itunes'
import {
  fetchSpotifyLikedSongs,
  handleSpotifyCallback,
} from './services/spotify'
import type {
  ActiveRoundPayload,
  GameOverPayload,
  GameSettings,
  MusicProvider,
  PlayerInfo,
  RoundRevealPayload,
  Screen,
  Track,
  TransportMode,
} from './types'

const STORAGE_TRACKS = 'songclash_saved_tracks_v1'
const AVATAR_COLORS = [
  '#8b5cf6',
  '#10b981',
  '#ec4899',
  '#f59e0b',
  '#3b82f6',
  '#06b6d4',
  '#ef4444',
]

function pickRandomColor(): string {
  return AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)]
}

function getInitialRoomFromUrl(): string {
  const params = new URLSearchParams(window.location.search)
  return (params.get('room') ?? '').trim().toUpperCase().slice(0, 8)
}

function setRoomInUrl(code: string | null): void {
  const url = new URL(window.location.href)
  if (code) {
    url.searchParams.set('room', code)
  } else {
    url.searchParams.delete('room')
  }
  window.history.replaceState({}, '', url.toString())
}

function loadSavedTracks(): Track[] {
  try {
    const raw = localStorage.getItem(STORAGE_TRACKS)
    if (!raw) return []
    const parsed = JSON.parse(raw) as Track[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function uniqueProviders(tracks: Track[]): MusicProvider[] {
  return Array.from(new Set(tracks.map((t) => t.provider)))
}

export default function App() {
  const [screen, setScreen] = useState<Screen>('home')
  const [displayName, setDisplayName] = useState(
    () => localStorage.getItem('songclash_name') ?? 'Player',
  )
  const [avatarColor] = useState(pickRandomColor)
  const [localTracks, setLocalTracks] = useState<Track[]>(loadSavedTracks)

  // Room & P2P state
  const [joinCodeInput, setJoinCodeInput] = useState(getInitialRoomFromUrl)
  const [roomCode, setRoomCode] = useState('')
  const [transportMode, setTransportMode] = useState<TransportMode>('auto')
  const [relayHealth, setRelayHealth] = useState<RelayHealth | null>(null)
  const [selfId, setSelfId] = useState('')
  const [isHost, setIsHost] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [showManualAdvanced, setShowManualAdvanced] = useState(false)
  const [p2pError, setP2pError] = useState<string | null>(null)
  const [oauthBanner, setOauthBanner] = useState<string | null>(null)

  const [manualModalRole, setManualModalRole] = useState<
    'host' | 'guest' | null
  >(null)
  const [manualController, setManualController] =
    useState<ManualWebRtcController | null>(null)

  const [players, setPlayers] = useState<PlayerInfo[]>([])
  const [remoteTracksByPeer, setRemoteTracksByPeer] = useState<
    Record<string, Track[]>
  >({})
  const [settings, setSettings] = useState<GameSettings>({
    totalRounds: 10,
    snippetDurationSec: 5,
    answerTimeSec: 15,
  })

  // Live match state
  const [activeRound, setActiveRound] = useState<ActiveRoundPayload | null>(null)
  const [roundReveal, setRoundReveal] = useState<RoundRevealPayload | null>(null)
  const [answeredPeerIds, setAnsweredPeerIds] = useState<string[]>([])
  const [selectedChoiceId, setSelectedChoiceId] = useState<string | null>(null)
  const [gameOverPayload, setGameOverPayload] =
    useState<GameOverPayload | null>(null)

  // Refs for fresh state inside WebRTC event callbacks
  const transportRef = useRef<PeerTransport | null>(null)
  const autoJoinedRef = useRef(false)
  const isHostRef = useRef(isHost)
  const selfIdRef = useRef(selfId)
  const displayNameRef = useRef(displayName)
  const localTracksRef = useRef(localTracks)
  const remoteTracksRef = useRef(remoteTracksByPeer)
  const playersRef = useRef(players)
  const settingsRef = useRef(settings)
  const activeRoundRef = useRef(activeRound)

  // Host-only match engine refs
  const plannedRoundsRef = useRef<PlannedRound[]>([])
  const roundAnswersRef = useRef<
    Record<string, { choiceId: string; elapsedMs: number }>
  >({})
  const roundRevealedRef = useRef(false)
  const roundTimerRef = useRef<number | null>(null)
  const scoresRef = useRef<Record<string, number>>({})
  const streaksRef = useRef<Record<string, number>>({})
  const statsRef = useRef<Record<string, PlayerMatchStats>>({})
  const ownerMissesRef = useRef<
    Record<string, { name: string; misses: number; total: number }>
  >({})

  useEffect(() => {
    isHostRef.current = isHost
  }, [isHost])
  useEffect(() => {
    selfIdRef.current = selfId
  }, [selfId])
  useEffect(() => {
    displayNameRef.current = displayName
    localStorage.setItem('songclash_name', displayName)
  }, [displayName])
  useEffect(() => {
    localTracksRef.current = localTracks
    try {
      localStorage.setItem(
        STORAGE_TRACKS,
        JSON.stringify(localTracks.slice(0, 120)),
      )
    } catch {
      // Ignore storage quota errors
    }
  }, [localTracks])
  useEffect(() => {
    remoteTracksRef.current = remoteTracksByPeer
  }, [remoteTracksByPeer])
  useEffect(() => {
    playersRef.current = players
  }, [players])
  useEffect(() => {
    settingsRef.current = settings
  }, [settings])
  useEffect(() => {
    activeRoundRef.current = activeRound
  }, [activeRound])

  // Poll live Nostr relay health while in an auto P2P room
  useEffect(() => {
    if (screen === 'home' || transportMode !== 'auto') return
    const update = () => {
      const h = transportRef.current?.getRelayHealth?.() ?? null
      setRelayHealth(h)
    }
    update()
    const id = window.setInterval(update, 1500)
    return () => window.clearInterval(id)
  }, [screen, transportMode])

  const addLocalTracks = useCallback((incoming: Track[]) => {
    setLocalTracks((prev) => {
      const seen = new Set(
        prev.map((t) => normalizeTrackKey(t.title, t.artist)),
      )
      const merged = [...prev]
      for (const t of incoming) {
        const key = normalizeTrackKey(t.title, t.artist)
        if (seen.has(key)) continue
        seen.add(key)
        merged.push(t)
      }
      return merged
    })
  }, [])

  const removeLocalTrack = useCallback((trackId: string) => {
    setLocalTracks((prev) => prev.filter((t) => t.id !== trackId))
  }, [])

  const clearLocalTracks = useCallback(() => {
    setLocalTracks([])
  }, [])

  // Broadcast our profile + tracks to peers
  const sendSelfHelloAndTracks = useCallback(
    (targetPeerId?: string, needsReply = false) => {
      const transport = transportRef.current
      if (!transport) return

      const myTracks = localTracksRef.current.map((t) => ({
        ...t,
        ownerPeerId: transport.selfId,
        ownerName: displayNameRef.current || 'Player',
      }))

      transport.send(
        {
          type: 'HELLO',
          peerId: transport.selfId,
          name: displayNameRef.current || 'Player',
          avatarColor,
          providers: uniqueProviders(myTracks),
          trackCount: myTracks.length,
          isHost: isHostRef.current,
          ready: true,
          needsReply,
        },
        targetPeerId,
      )

      transport.send(
        {
          type: 'TRACK_POOL',
          peerId: transport.selfId,
          ownerName: displayNameRef.current || 'Player',
          tracks: myTracks,
        },
        targetPeerId,
      )
    },
    [avatarColor],
  )

  const syncLocalProfileToRoom = useCallback(
    (nextName: string, nextTracks: Track[]) => {
      const id = selfIdRef.current
      if (!id) return
      setPlayers((prev) =>
        prev.map((p) =>
          p.peerId === id
            ? {
                ...p,
                name: nextName || 'Player',
                providers: uniqueProviders(nextTracks),
                trackCount: nextTracks.length,
              }
            : p,
        ),
      )
      sendSelfHelloAndTracks(undefined, false)
    },
    [sendSelfHelloAndTracks],
  )

  const handleDisplayNameChange = useCallback(
    (nextName: string) => {
      setDisplayName(nextName)
      displayNameRef.current = nextName
      syncLocalProfileToRoom(nextName, localTracksRef.current)
    },
    [syncLocalProfileToRoom],
  )

  const handleAddLocalTracks = useCallback(
    (incoming: Track[]) => {
      addLocalTracks(incoming)
      window.setTimeout(() => {
        syncLocalProfileToRoom(displayNameRef.current, localTracksRef.current)
      }, 0)
    },
    [addLocalTracks, syncLocalProfileToRoom],
  )

  const handleRemoveLocalTrack = useCallback(
    (trackId: string) => {
      removeLocalTrack(trackId)
      window.setTimeout(() => {
        syncLocalProfileToRoom(displayNameRef.current, localTracksRef.current)
      }, 0)
    },
    [removeLocalTrack, syncLocalProfileToRoom],
  )

  const handleClearLocalTracks = useCallback(() => {
    clearLocalTracks()
    window.setTimeout(() => {
      syncLocalProfileToRoom(displayNameRef.current, localTracksRef.current)
    }, 0)
  }, [clearLocalTracks, syncLocalProfileToRoom])

  const clearRoundTimer = useCallback(() => {
    if (roundTimerRef.current !== null) {
      window.clearTimeout(roundTimerRef.current)
      roundTimerRef.current = null
    }
  }, [])

  // Host: finalize current round and broadcast ROUND_REVEAL
  const finalizeCurrentRound = useCallback(() => {
    if (!isHostRef.current || roundRevealedRef.current) return
    const round = activeRoundRef.current
    if (!round) return
    const planned = plannedRoundsRef.current[round.roundIndex]
    if (!planned) return

    roundRevealedRef.current = true
    clearRoundTimer()

    const { results, nextScores, nextStreaks } = evaluateRoundAnswers({
      players: playersRef.current,
      answers: roundAnswersRef.current,
      correctChoiceId: planned.correctChoiceId,
      answerTimeSec: round.answerTimeSec,
      prevScores: scoresRef.current,
      prevStreaks: streaksRef.current,
    })

    scoresRef.current = nextScores
    streaksRef.current = nextStreaks

    const ownerKey = planned.track.ownerPeerId ?? 'shared'
    const ownerEntry = ownerMissesRef.current[ownerKey] ?? {
      name: planned.track.ownerName ?? 'Shared',
      misses: 0,
      total: 0,
    }

    for (const r of results) {
      const st = statsRef.current[r.peerId] ?? {
        correctCount: 0,
        bestStreak: 0,
        fastestGuessMs: null,
      }
      if (r.correct) {
        st.correctCount += 1
        st.bestStreak = Math.max(st.bestStreak, r.streak)
        if (
          r.elapsedMs !== null &&
          (st.fastestGuessMs === null || r.elapsedMs < st.fastestGuessMs)
        ) {
          st.fastestGuessMs = r.elapsedMs
        }
      } else {
        ownerEntry.misses += 1
      }
      ownerEntry.total += 1
      statsRef.current[r.peerId] = st
    }
    ownerMissesRef.current[ownerKey] = ownerEntry

    const revealPayload: RoundRevealPayload = {
      roundIndex: round.roundIndex,
      correctChoiceId: planned.correctChoiceId,
      track: planned.track,
      results,
      scores: nextScores,
      streaks: nextStreaks,
    }

    setRoundReveal(revealPayload)
    setPlayers((prev) =>
      prev.map((p) => ({
        ...p,
        score: nextScores[p.peerId] ?? p.score,
        streak: nextStreaks[p.peerId] ?? p.streak,
      })),
    )

    transportRef.current?.send({
      type: 'ROUND_REVEAL',
      payload: revealPayload,
    })
  }, [clearRoundTimer])

  // Host: record a player's answer and auto-reveal if everyone answered
  const handleHostRecordAnswer = useCallback(
    (roundIndex: number, peerId: string, choiceId: string, elapsedMs: number) => {
      if (!isHostRef.current || roundRevealedRef.current) return
      const current = activeRoundRef.current
      if (!current || current.roundIndex !== roundIndex) return
      if (roundAnswersRef.current[peerId]) return

      roundAnswersRef.current[peerId] = { choiceId, elapsedMs }
      const answeredIds = Object.keys(roundAnswersRef.current)
      setAnsweredPeerIds(answeredIds)

      transportRef.current?.send({
        type: 'ANSWER_ACK',
        roundIndex,
        answeredPeerIds: answeredIds,
      })

      const connectedCount = playersRef.current.length
      if (answeredIds.length >= connectedCount) {
        finalizeCurrentRound()
      }
    },
    [finalizeCurrentRound],
  )

  // Host: launch a specific round index
  const launchRound = useCallback(
    (index: number) => {
      const planned = plannedRoundsRef.current[index]
      if (!planned) return

      clearRoundTimer()
      roundAnswersRef.current = {}
      roundRevealedRef.current = false

      const payload: ActiveRoundPayload = {
        roundIndex: index,
        totalRounds: plannedRoundsRef.current.length,
        snippetUrl: planned.track.previewUrl,
        startOffsetSec: planned.startOffsetSec,
        snippetDurationSec: settingsRef.current.snippetDurationSec,
        answerTimeSec: settingsRef.current.answerTimeSec,
        options: planned.options,
        startedAt: Date.now(),
      }

      setActiveRound(payload)
      setRoundReveal(null)
      setAnsweredPeerIds([])
      setSelectedChoiceId(null)
      setScreen('round')

      transportRef.current?.send({ type: 'ROUND_START', payload })

      roundTimerRef.current = window.setTimeout(() => {
        finalizeCurrentRound()
      }, payload.answerTimeSec * 1000 + 300)
    },
    [clearRoundTimer, finalizeCurrentRound],
  )

  // Deterministic host failover: if no host remains, lowest peerId becomes host
  const ensureHostExists = useCallback(
    (nextPlayers: PlayerInfo[]) => {
      if (nextPlayers.length === 0) return nextPlayers
      const hosts = nextPlayers.filter((p) => p.isHost)
      if (hosts.length === 1) return nextPlayers

      // Tie-break or elect lowest peerId as the single authoritative host
      const sorted = [...nextPlayers].sort((a, b) =>
        a.peerId.localeCompare(b.peerId),
      )
      const winnerId =
        hosts.length > 1
          ? [...hosts].sort((a, b) => a.peerId.localeCompare(b.peerId))[0]
              .peerId
          : sorted[0].peerId

      const iAmNowHost = winnerId === selfIdRef.current
      if (iAmNowHost !== isHostRef.current) {
        isHostRef.current = iAmNowHost
        setIsHost(iAmNowHost)
      }

      return nextPlayers.map((p) => ({
        ...p,
        isHost: p.peerId === winnerId,
      }))
    },
    [],
  )

  const handleIncomingMessage = useCallback(
    (msg: P2PMessage, fromPeerId: string) => {
      switch (msg.type) {
        case 'HELLO': {
          setPlayers((prev) => {
            const exists = prev.some((p) => p.peerId === msg.peerId)
            const updated: PlayerInfo = {
              peerId: msg.peerId,
              name: msg.name,
              avatarColor: msg.avatarColor,
              providers: msg.providers,
              trackCount: msg.trackCount,
              isHost: msg.isHost,
              ready: msg.ready,
              score: scoresRef.current[msg.peerId] ?? 0,
              streak: streaksRef.current[msg.peerId] ?? 0,
              connected: true,
            }
            const next = exists
              ? prev.map((p) => (p.peerId === msg.peerId ? updated : p))
              : [...prev, updated]
            return ensureHostExists(next)
          })

          // Symmetric handshake reply so neither peer ever misses tracks or settings
          if (msg.needsReply) {
            sendSelfHelloAndTracks(fromPeerId, false)
            if (isHostRef.current) {
              transportRef.current?.send(
                { type: 'SETTINGS_UPDATE', settings: settingsRef.current },
                fromPeerId,
              )
            }
          }
          break
        }
        case 'TRACK_POOL': {
          setRemoteTracksByPeer((prev) => ({
            ...prev,
            [msg.peerId]: msg.tracks.map((t) => ({
              ...t,
              ownerPeerId: msg.peerId,
              ownerName: msg.ownerName,
            })),
          }))
          break
        }
        case 'SETTINGS_UPDATE': {
          setSettings(msg.settings)
          break
        }
        case 'GAME_START': {
          setGameOverPayload(null)
          setPlayers((prev) => prev.map((p) => ({ ...p, score: 0, streak: 0 })))
          break
        }
        case 'ROUND_START': {
          setActiveRound(msg.payload)
          setRoundReveal(null)
          setAnsweredPeerIds([])
          setSelectedChoiceId(null)
          setScreen('round')
          break
        }
        case 'ANSWER_SUBMIT': {
          handleHostRecordAnswer(
            msg.roundIndex,
            fromPeerId,
            msg.choiceId,
            msg.elapsedMs,
          )
          break
        }
        case 'ANSWER_ACK': {
          if (activeRoundRef.current?.roundIndex === msg.roundIndex) {
            setAnsweredPeerIds(msg.answeredPeerIds)
          }
          break
        }
        case 'ROUND_REVEAL': {
          setRoundReveal(msg.payload)
          setPlayers((prev) =>
            prev.map((p) => ({
              ...p,
              score: msg.payload.scores[p.peerId] ?? p.score,
              streak: msg.payload.streaks[p.peerId] ?? p.streak,
            })),
          )
          break
        }
        case 'GAME_OVER': {
          setGameOverPayload(msg.payload)
          setScreen('gameover')
          break
        }
        case 'RETURN_TO_LOBBY': {
          setActiveRound(null)
          setRoundReveal(null)
          setGameOverPayload(null)
          setScreen('lobby')
          break
        }
      }
    },
    [ensureHostExists, handleHostRecordAnswer, sendSelfHelloAndTracks],
  )

  const attachTransport = useCallback(
    (
      transport: PeerTransport,
      code: string,
      hostRole: boolean,
      mode: TransportMode,
    ) => {
      transportRef.current?.destroy()
      transportRef.current = transport

      setSelfId(transport.selfId)
      selfIdRef.current = transport.selfId
      setRoomCode(code)
      setIsHost(hostRole)
      isHostRef.current = hostRole
      setTransportMode(mode)
      setRemoteTracksByPeer({})

      if (mode === 'auto') {
        setRoomInUrl(code)
      }

      const selfPlayer: PlayerInfo = {
        peerId: transport.selfId,
        name: displayNameRef.current || 'Player',
        avatarColor,
        providers: uniqueProviders(localTracksRef.current),
        trackCount: localTracksRef.current.length,
        isHost: hostRole,
        ready: true,
        score: 0,
        streak: 0,
        connected: true,
      }
      setPlayers([selfPlayer])

      transport.onMessage((msg, fromId) => handleIncomingMessage(msg, fromId))
      transport.onPeerJoin((peerId) => {
        sendSelfHelloAndTracks(peerId, true)
        if (isHostRef.current) {
          transport.send(
            { type: 'SETTINGS_UPDATE', settings: settingsRef.current },
            peerId,
          )
        }
      })
      transport.onPeerLeave((peerId) => {
        setPlayers((prev) =>
          ensureHostExists(prev.filter((p) => p.peerId !== peerId)),
        )
        setRemoteTracksByPeer((prev) => {
          const copy = { ...prev }
          delete copy[peerId]
          return copy
        })
      })
      transport.onError((message) => {
        setP2pError(message)
      })

      setScreen('lobby')
    },
    [avatarColor, ensureHostExists, handleIncomingMessage, sendSelfHelloAndTracks],
  )

  const joinAutoRoomByCode = useCallback(
    async (rawCode: string, hostRole: boolean) => {
      const code = rawCode.trim().toUpperCase()
      if (!code) {
        setP2pError('Enter a room code to join.')
        return
      }
      setConnecting(true)
      setP2pError(null)
      try {
        const transport = await createTrysteroTransport(code)
        attachTransport(transport, code, hostRole, 'auto')
      } catch (err) {
        setP2pError(
          err instanceof Error ? err.message : 'Could not connect to P2P room.',
        )
      } finally {
        setConnecting(false)
      }
    },
    [attachTransport],
  )

  const handleCreateAutoRoom = async () => {
    const code = generateRoomCode()
    await joinAutoRoomByCode(code, true)
  }

  const handleJoinAutoRoom = async (e?: React.FormEvent) => {
    e?.preventDefault()
    await joinAutoRoomByCode(joinCodeInput, false)
  }

  // Handle Spotify PKCE OAuth callback + seamless ?room= auto-join on mount
  useEffect(() => {
    if (autoJoinedRef.current) return
    autoJoinedRef.current = true
    let cancelled = false

    void (async () => {
      const urlRoom = getInitialRoomFromUrl()
      const res = await handleSpotifyCallback()
      if (cancelled) return

      const targetRoom = res.returnRoom || urlRoom
      if (targetRoom) {
        setJoinCodeInput(targetRoom)
        // Auto-join immediately so invite links and OAuth returns are zero-click
        void joinAutoRoomByCode(targetRoom, false)
      }

      if (res.error) {
        setP2pError(res.error)
        return
      }

      if (res.token) {
        setOauthBanner('Spotify connected! Syncing your liked songs...')
        try {
          const { displayName: spName, tracks } = await fetchSpotifyLikedSongs(
            res.token,
            50,
            (done, total) => {
              if (!cancelled) {
                setOauthBanner(
                  `Resolving Spotify previews (${done}/${total})...`,
                )
              }
            },
          )
          if (cancelled) return
          if (spName && displayNameRef.current === 'Player') {
            handleDisplayNameChange(spName)
          }
          handleAddLocalTracks(tracks)
          setOauthBanner(
            `Synced ${tracks.length} playable songs from Spotify!`,
          )
          window.setTimeout(() => {
            if (!cancelled) setOauthBanner(null)
          }, 4000)
        } catch (err) {
          if (!cancelled) {
            setOauthBanner(null)
            setP2pError(
              err instanceof Error
                ? err.message
                : 'Failed to load Spotify liked songs.',
            )
          }
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [handleAddLocalTracks, handleDisplayNameChange, joinAutoRoomByCode])

  const handleStartManualRoom = (role: 'host' | 'guest') => {
    setP2pError(null)
    const ctrl = createManualWebRtcController()
    setManualController(ctrl)
    attachTransport(ctrl.transport, 'DIRECT', role === 'host', 'manual')
    setManualModalRole(role)
  }

  const handleLeaveRoom = () => {
    clearRoundTimer()
    transportRef.current?.destroy()
    transportRef.current = null
    setManualController(null)
    setManualModalRole(null)
    setRelayHealth(null)
    setSelfId('')
    setRoomCode('')
    setRoomInUrl(null)
    setPlayers([])
    setRemoteTracksByPeer({})
    setActiveRound(null)
    setRoundReveal(null)
    setGameOverPayload(null)
    setScreen('home')
  }

  useEffect(() => {
    return () => {
      clearRoundTimer()
      transportRef.current?.destroy()
    }
  }, [clearRoundTimer])

  const combinedTrackPool = useMemo(() => {
    const mine = localTracks.map((t) => ({
      ...t,
      ownerPeerId: selfId || 'local',
      ownerName: displayName || 'Player',
    }))
    const remotes = Object.values(remoteTracksByPeer).flat()
    return [...mine, ...remotes]
  }, [localTracks, remoteTracksByPeer, selfId, displayName])

  const handleUpdateSettings = (next: GameSettings) => {
    setSettings(next)
    if (isHostRef.current) {
      transportRef.current?.send({ type: 'SETTINGS_UPDATE', settings: next })
    }
  }

  const handleStartGame = () => {
    if (!isHostRef.current) return
    const allTracks = [
      ...localTracksRef.current.map((t) => ({
        ...t,
        ownerPeerId: selfIdRef.current,
        ownerName: displayNameRef.current || 'Player',
      })),
      ...Object.values(remoteTracksRef.current).flat(),
    ]

    const rounds = buildMatchRounds(allTracks, settingsRef.current)
    if (rounds.length === 0) {
      setP2pError('Add at least one playable song before starting.')
      return
    }

    plannedRoundsRef.current = rounds
    scoresRef.current = {}
    streaksRef.current = {}
    statsRef.current = {}
    ownerMissesRef.current = {}
    setGameOverPayload(null)
    setPlayers((prev) => prev.map((p) => ({ ...p, score: 0, streak: 0 })))

    transportRef.current?.send({
      type: 'GAME_START',
      totalRounds: rounds.length,
    })

    launchRound(0)
  }

  const handleSelectChoice = (choiceId: string) => {
    if (!activeRound || roundReveal || selectedChoiceId) return
    const elapsedMs = Math.max(0, Date.now() - activeRound.startedAt)
    setSelectedChoiceId(choiceId)

    if (isHostRef.current) {
      handleHostRecordAnswer(
        activeRound.roundIndex,
        selfIdRef.current,
        choiceId,
        elapsedMs,
      )
    } else {
      transportRef.current?.send({
        type: 'ANSWER_SUBMIT',
        roundIndex: activeRound.roundIndex,
        peerId: selfIdRef.current,
        choiceId,
        elapsedMs,
      })
    }
  }

  const handleNextRound = () => {
    if (!isHostRef.current || !activeRound) return
    const nextIdx = activeRound.roundIndex + 1
    if (nextIdx < plannedRoundsRef.current.length) {
      launchRound(nextIdx)
    } else {
      const payload = buildGameOverPayload(
        playersRef.current,
        scoresRef.current,
        statsRef.current,
        plannedRoundsRef.current.length,
        ownerMissesRef.current,
      )
      setGameOverPayload(payload)
      setScreen('gameover')
      transportRef.current?.send({ type: 'GAME_OVER', payload })
    }
  }

  const handleReturnToLobby = () => {
    if (!isHostRef.current) return
    clearRoundTimer()
    setActiveRound(null)
    setRoundReveal(null)
    setGameOverPayload(null)
    setScreen('lobby')
    transportRef.current?.send({ type: 'RETURN_TO_LOBBY' })
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      {/* Subtle Ambient Background */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -left-24 -top-24 h-96 w-96 rounded-full bg-violet-600/10 blur-3xl" />
        <div className="absolute -right-24 top-1/3 h-96 w-96 rounded-full bg-emerald-500/8 blur-3xl" />
        <div className="absolute bottom-0 left-1/3 h-80 w-80 rounded-full bg-rose-500/8 blur-3xl" />
      </div>

      {/* Top Navigation Header */}
      <header className="relative z-10 border-b border-zinc-900/80 bg-zinc-950/70 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-fuchsia-600 shadow-lg shadow-violet-600/25">
              <Disc3 className="h-5 w-5 text-white" />
            </div>
            <div>
              <h1 className="text-base font-extrabold tracking-tight text-white">
                SongClash
              </h1>
              <p className="text-[11px] text-zinc-400">
                Serverless P2P Music Guessing • Spotify &amp; Apple Music
              </p>
            </div>
          </div>

          <div className="hidden items-center gap-2 text-xs text-zinc-400 sm:flex">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900/80 px-3 py-1">
              <Globe className="h-3.5 w-3.5 text-emerald-400" />
              100% WebRTC P2P • No Backend Server
            </span>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-5xl px-4 py-8">
        {oauthBanner && (
          <div className="mb-5 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-950/40 px-4 py-3 text-xs text-emerald-200">
            <Sparkles className="h-4 w-4 shrink-0 text-emerald-400" />
            {oauthBanner}
          </div>
        )}

        {p2pError && (
          <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-950/40 px-4 py-3 text-xs text-red-200">
            <span>{p2pError}</span>
            <button
              type="button"
              onClick={() => setP2pError(null)}
              className="text-red-300 underline hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}

        {screen === 'home' && (
          <div className="mx-auto max-w-4xl space-y-6">
            {/* Hero */}
            <div className="text-center">
              <div className="inline-flex items-center gap-2 rounded-full border border-violet-500/30 bg-violet-500/10 px-3.5 py-1 text-xs font-medium text-violet-300">
                <Radio className="h-3.5 w-3.5" />
                Realtime Browser-to-Browser Multiple-Choice Music Battle
              </div>
              <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
                Guess each other&apos;s liked songs from a short snippet
              </h2>
              <p className="mx-auto mt-2 max-w-xl text-sm text-zinc-400">
                Create a room, share the link or QR code, and friends auto-join
                over direct WebRTC P2P — zero servers, zero signups.
              </p>
            </div>

            {/* Step 1: Player Name + Instant P2P Room Join/Create */}
            <div className="grid gap-5 md:grid-cols-2">
              <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/75 p-5 backdrop-blur">
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Your Display Name
                </label>
                <input
                  type="text"
                  value={displayName}
                  maxLength={24}
                  onChange={(e) => handleDisplayNameChange(e.target.value)}
                  placeholder="Enter your name..."
                  className="mt-1.5 w-full rounded-xl border border-zinc-700/80 bg-zinc-950 px-3.5 py-2.5 text-sm font-medium text-white placeholder:text-zinc-500 focus:border-violet-500 focus:outline-none"
                />

                <div className="mt-5 space-y-3">
                  <button
                    type="button"
                    disabled={connecting}
                    onClick={handleCreateAutoRoom}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-violet-600/25 transition hover:from-violet-500 hover:to-fuchsia-500 disabled:opacity-50"
                  >
                    {connecting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Users className="h-4 w-4" />
                    )}
                    {connecting ? 'Connecting P2P...' : 'Create P2P Room'}
                  </button>

                  <div className="relative flex items-center py-1">
                    <div className="flex-grow border-t border-zinc-800" />
                    <span className="mx-3 text-[11px] uppercase tracking-wider text-zinc-500">
                      or join by code
                    </span>
                    <div className="flex-grow border-t border-zinc-800" />
                  </div>

                  <form onSubmit={handleJoinAutoRoom} className="flex gap-2">
                    <input
                      type="text"
                      value={joinCodeInput}
                      onChange={(e) =>
                        setJoinCodeInput(e.target.value.toUpperCase())
                      }
                      maxLength={8}
                      placeholder="ROOM CODE"
                      className="flex-1 rounded-xl border border-zinc-700/80 bg-zinc-950 px-3.5 py-2.5 font-mono text-sm font-bold tracking-[0.18em] text-white uppercase placeholder:font-sans placeholder:tracking-normal placeholder:font-normal placeholder:text-zinc-500 focus:border-violet-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={connecting || !joinCodeInput.trim()}
                      className="rounded-xl border border-violet-500/40 bg-violet-500/15 px-5 py-2.5 text-sm font-semibold text-violet-200 transition hover:bg-violet-500/25 disabled:opacity-40"
                    >
                      Join
                    </button>
                  </form>
                </div>
              </div>

              {/* How It Works + Collapsible Advanced Direct WebRTC */}
              <div className="flex flex-col justify-between rounded-2xl border border-zinc-800/80 bg-zinc-900/75 p-5 backdrop-blur">
                <div>
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                    <Music className="h-4 w-4 text-violet-400" />
                    How It Works
                  </h3>
                  <ul className="mt-3 space-y-2.5 text-xs text-zinc-400">
                    <li className="flex gap-2.5">
                      <span className="font-mono font-bold text-violet-400">
                        01
                      </span>
                      Paste any Spotify or Apple Music playlist link, copy-paste
                      your Liked Songs, or pick a quick pack — no API keys
                      needed.
                    </li>
                    <li className="flex gap-2.5">
                      <span className="font-mono font-bold text-violet-400">
                        02
                      </span>
                      Share your invite link or QR code — friends land straight
                      in your P2P lobby automatically.
                    </li>
                    <li className="flex gap-2.5">
                      <span className="font-mono font-bold text-violet-400">
                        03
                      </span>
                      Listen to synced short snippets, pick from 4 multiple
                      choice answers, and climb the leaderboard!
                    </li>
                  </ul>
                </div>

                <div className="mt-5 border-t border-zinc-800/80 pt-3">
                  <button
                    type="button"
                    onClick={() => setShowManualAdvanced((v) => !v)}
                    className="flex w-full items-center justify-between text-xs font-medium text-zinc-400 hover:text-zinc-200"
                  >
                    <span className="flex items-center gap-1.5">
                      <Link2 className="h-3.5 w-3.5 text-emerald-400" />
                      Advanced: Zero-Relay Manual WebRTC Pairing
                    </span>
                    {showManualAdvanced ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>

                  {showManualAdvanced && (
                    <div className="mt-2.5 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
                      <p className="text-[11px] text-zinc-400">
                        Pair directly by copy-pasting WebRTC Offer/Answer codes
                        with zero external signaling relays.
                      </p>
                      <div className="mt-2.5 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => handleStartManualRoom('host')}
                          className="rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
                        >
                          Host Direct
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStartManualRoom('guest')}
                          className="rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
                        >
                          Join Direct
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Step 2: Music Library Connections */}
            <MusicLibraryPanel
              tracks={localTracks}
              onAddTracks={handleAddLocalTracks}
              onRemoveTrack={handleRemoveLocalTrack}
              onClearTracks={handleClearLocalTracks}
              onSuggestedName={(name) => {
                if (displayName === 'Player') handleDisplayNameChange(name)
              }}
              activeRoomCode={joinCodeInput || undefined}
            />
          </div>
        )}

        {screen === 'lobby' && (
          <LobbyView
            roomCode={roomCode}
            transportMode={transportMode}
            relayHealth={relayHealth}
            selfId={selfId}
            displayName={displayName}
            onChangeDisplayName={handleDisplayNameChange}
            isHost={isHost}
            players={players}
            totalPoolCount={combinedTrackPool.length}
            settings={settings}
            localTracks={localTracks}
            onUpdateSettings={handleUpdateSettings}
            onAddTracks={handleAddLocalTracks}
            onRemoveTrack={handleRemoveLocalTrack}
            onClearTracks={handleClearLocalTracks}
            onStartGame={handleStartGame}
            onOpenManualPairing={
              transportMode === 'manual'
                ? () => setManualModalRole(isHost ? 'host' : 'guest')
                : undefined
            }
            onLeaveRoom={handleLeaveRoom}
          />
        )}

        {screen === 'round' && activeRound && (
          <RoundView
            round={activeRound}
            reveal={roundReveal}
            players={players}
            selfId={selfId}
            isHost={isHost}
            answeredPeerIds={answeredPeerIds}
            selectedChoiceId={selectedChoiceId}
            onSelectChoice={handleSelectChoice}
            onNextRound={handleNextRound}
          />
        )}

        {screen === 'gameover' && gameOverPayload && (
          <GameOverView
            payload={gameOverPayload}
            selfId={selfId}
            isHost={isHost}
            onReturnToLobby={handleReturnToLobby}
            onPlayAgain={handleStartGame}
          />
        )}
      </main>

      {manualModalRole && manualController && (
        <ManualWebRtcModal
          role={manualModalRole}
          controller={manualController}
          onClose={() => setManualModalRole(null)}
        />
      )}
    </div>
  )
}
