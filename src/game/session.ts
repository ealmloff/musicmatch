import type { P2PMessage, PeerTransport, Snapshot } from '../p2p/protocol'
import type { GameSettings, PlayerInfo, Track } from '../types'
import {
  buildGameOverPayload,
  buildMatchRounds,
  evaluateRoundAnswers,
  type PlannedRound,
  type PlayerMatchStats,
} from './gameEngine'
import { normalizeTrackKey } from '../services/itunes'

const colors = ['pink', 'blue', 'yellow', 'green']
export const maxTracks = 120
const batchSize = 6
const deliveryGraceMs = 750

function guestStart(startedAt: number, sentAt: number) {
  // Use the host deadline, falling back to relative time for skewed clocks.
  const delta = Date.now() - sentAt
  return delta < 0 || delta > 3000 ? startedAt + delta : startedAt
}
type Upload = { revision: number; parts: number; chunks: Map<number, Track[]> }
type Submission = Extract<P2PMessage, { type: 'answer' }>

function player(peerId: string, name: string, isHost: boolean): PlayerInfo {
  return {
    peerId,
    name,
    isHost,
    avatarColor: colors[parseInt(peerId.slice(-1), 16) % 4] ?? 'pink',
    trackCount: 0,
    providers: [],
    ready: true,
    score: 0,
    streak: 0,
    connected: true,
  }
}

function mediaUrl(url: string) {
  return (
    typeof url === 'string' &&
    url.length <= 1500 &&
    /^https:\/\/[\w.-]+\.(mzstatic\.com|itunes\.apple\.com|scdn\.co|spotifycdn\.com)\//i.test(
      url,
    )
  )
}

function cleanTrack(t: Track): Track {
  return {
    id: String(t.id).slice(0, 100),
    title: String(t.title).slice(0, 100),
    artist: String(t.artist).slice(0, 100),
    provider: t.provider,
    album: '',
    previewUrl: t.previewUrl,
    artworkUrl: mediaUrl(t.artworkUrl) ? t.artworkUrl : '',
  }
}

export class Session {
  readonly transport: PeerTransport
  readonly hosting: boolean
  readonly id: string
  host = ''
  private listeners = new Set<() => void>()
  private pools = new Map<string, Track[]>()
  private received = new Map<string, number>()
  private uploads = new Map<string, Upload>()
  private revision = 0
  private name: string
  private rounds: PlannedRound[] = []
  private answers: Record<string, { choiceId: string; elapsedMs: number }> = {}
  private stats: Record<string, PlayerMatchStats> = {}
  private misses: Record<
    string,
    { name: string; misses: number; total: number }
  > = {}
  private pending: Submission | null = null
  private lastResponse = 0
  private since = Date.now()
  private lastSync = 0
  private unconfirmed = new Map<string, number>()
  private ticker: number
  private deadline?: number
  private closed = false
  private view: {
    state: Snapshot
    selected: string | null
    localStart: number
    status: string
    error: string
    syncing: boolean
    ended: boolean
  }

  constructor(
    transport: PeerTransport,
    hosting: boolean,
    name: string,
    host = '',
  ) {
    this.transport = transport
    this.id = transport.selfId
    this.hosting = hosting
    this.name = name
    this.host = hosting ? this.id : host
    this.view = {
      state: {
        version: hosting ? Date.now() * 100 : 0,
        players: hosting ? [player(this.id, name, true)] : [],
        settings: { totalRounds: 10, snippetDurationSec: 5, answerTimeSec: 15 },
        round: null,
        reveal: null,
        answered: [],
        final: null,
        songCount: 0,
      },
      localStart: 0,
      selected: null,
      status: 'Connecting…',
      error: '',
      syncing: false,
      ended: false,
    }
    transport.onMessage((msg, id) => this.receive(msg, id))
    transport.onPeerJoin((id) => {
      if (!hosting && (!this.host || this.host === id)) {
        this.host = id
        this.sync()
      }
    })
    transport.onPeerLeave((id) => this.depart(id))
    transport.onError((error) => this.update({ error }))
    this.ticker = window.setInterval(this.tick, 500)
    window.addEventListener('online', this.retry)
    this.tick()
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  get = () => this.view
  get state() {
    return this.view.state
  }
  private update(fields: Partial<Session['view']>) {
    if (this.closed) return
    this.view = { ...this.view, ...fields }
    this.listeners.forEach((fn) => fn())
  }

  private tick = () => {
    const now = Date.now()
    const others = this.state.players.filter(
      (p) => p.peerId !== this.id && p.connected,
    )
    const routes = (
      this.hosting ? others.map((p) => p.peerId) : [this.host]
    ).map((id) => this.transport.route?.(id) ?? 'direct')
    let status = routes.includes('relay')
      ? 'Encrypted relay'
      : 'Direct connection'
    if (this.hosting && !others.length) {
      status =
        this.transport.mode === 'manual'
          ? 'Direct pairing'
          : this.transport.online?.()
            ? 'Room open'
            : now - this.since > 9000
              ? 'Invites offline'
              : 'Connecting…'
    }
    for (const [id, sent] of this.unconfirmed) {
      if (now - sent >= 1250) this.snapshot(id)
    }
    if (!this.hosting) {
      const stale = now - this.lastResponse > 8500
      if (stale)
        status = this.lastResponse
          ? 'Reconnecting…'
          : now - this.since > 10000
            ? 'Host not found'
            : 'Finding host…'
      if (
        now - this.lastSync >=
        (this.pending ? 900 : stale || this.view.syncing ? 2000 : 4000)
      )
        this.sync()
    }
    if (this.view.status !== status) this.update({ status })
  }

  retry = () => {
    this.since = Date.now()
    this.transport.retry?.()
    if (!this.hosting) this.sync()
    this.tick()
  }

  private sync() {
    this.lastSync = Date.now()
    const tracks = this.pools.get(this.id) ?? []
    this.transport.send(
      {
        type: 'sync',
        name: this.name,
        version: this.state.version,
        revision: this.revision,
        parts: Math.ceil(tracks.length / batchSize),
      },
      this.host || undefined,
    )
    if (this.pending) this.transport.send(this.pending, this.host)
    if (
      !this.view.syncing ||
      !this.host ||
      this.state.round ||
      this.state.final
    )
      return
    for (let i = 0; i < tracks.length; i += batchSize) {
      this.transport.send(
        {
          type: 'songs',
          revision: this.revision,
          index: i / batchSize,
          tracks: tracks.slice(i, i + batchSize),
        },
        this.host,
      )
    }
  }

  private snapshot(id: string) {
    this.unconfirmed.set(id, Date.now())
    this.transport.send(
      {
        type: 'state',
        state: this.state,
        sentAt: Date.now(),
        revision: this.received.get(id) ?? 0,
      },
      id,
    )
  }

  private publish(patch: Partial<Snapshot>) {
    const state = { ...this.state, ...patch, version: this.state.version + 1 }
    if (!state.round)
      state.songCount = new Set(
        this.tracks(state.players).map((t) =>
          normalizeTrackKey(t.title, t.artist),
        ),
      ).size
    this.update({ state })
    for (const p of state.players)
      if (p.connected && p.peerId !== this.id) this.snapshot(p.peerId)
  }

  private tracks(players: PlayerInfo[]) {
    return players
      .filter((p) => p.connected)
      .flatMap((p) =>
        (this.pools.get(p.peerId) ?? []).map((t) => ({
          ...t,
          ownerPeerId: p.peerId,
          ownerName: p.name,
        })),
      )
  }

  private depart(id: string) {
    if (!this.hosting) {
      if (id === this.host) this.update({ status: 'Reconnecting…' })
      return
    }
    this.uploads.delete(id)
    this.unconfirmed.delete(id)
    this.received.delete(id)
    this.pools.delete(id)
    if (!this.state.players.some((p) => p.peerId === id && p.connected)) return
    const players =
      this.state.round || this.state.final
        ? this.state.players.map((p) =>
            p.peerId === id ? { ...p, connected: false, trackCount: 0 } : p,
          )
        : this.state.players.filter((p) => p.peerId !== id)
    this.publish({ players })
    if (players.every((p) => !p.connected || this.answers[p.peerId]))
      this.reveal()
  }

  private receive(msg: P2PMessage, id: string) {
    if (this.closed || !msg || id === this.id) return
    if (!this.hosting) {
      if (id !== this.host) return
      if (msg.type === 'leave') {
        this.update({ ended: true, error: 'The host closed this room.' })
        this.close()
        return
      }
      if (msg.type === 'busy')
        return this.update({
          error:
            'The game is in progress or the room is full. Waiting for a spot…',
        })
      if (msg.type !== 'state' && msg.type !== 'pong') return
      this.lastResponse = Date.now()
      if (msg.revision === this.revision && this.view.syncing)
        this.update({ syncing: false })
      if (msg.revision < this.revision && !this.view.syncing)
        this.update({ syncing: true })
      if (
        msg.type === 'pong' ||
        !msg.state ||
        msg.state.version < this.state.version
      )
        return
      if (msg.state.version === this.state.version) {
        this.sync()
        return
      }
      const state = msg.state
      const round = state.round
      if (
        !state.players?.some((p) => p.peerId === this.id) ||
        !state.players.some((p) => p.peerId === this.host && p.isHost) ||
        (state.reveal?.track.artworkUrl &&
          !mediaUrl(state.reveal.track.artworkUrl)) ||
        (round &&
          (!mediaUrl(round.snippetUrl) ||
            !Array.isArray(round.options) ||
            round.options.length !== 4))
      )
        return
      const changed = round?.options[0].id !== this.state.round?.options[0].id
      if (changed || state.answered.includes(this.id) || state.reveal)
        this.pending = null
      this.update({
        state,
        selected: changed ? null : this.view.selected,
        error: '',
        localStart:
          changed && round
            ? guestStart(round.startedAt, msg.sentAt)
            : this.view.localStart,
      })
      this.sync()
      return
    }
    const member = this.state.players.find((p) => p.peerId === id)
    if (msg.type === 'sync') {
      if (
        !Number.isSafeInteger(msg.parts) ||
        msg.parts < 0 ||
        msg.parts > maxTracks / batchSize ||
        !Number.isSafeInteger(msg.revision) ||
        typeof msg.name !== 'string'
      )
        return
      if (
        !member &&
        (this.state.round ||
          this.state.final ||
          this.state.players.length >= 12)
      ) {
        this.transport.send({ type: 'busy' }, id)
        return
      }
      const name = msg.name.trim().slice(0, 22) || 'Player'
      if (msg.version === this.state.version) this.unconfirmed.delete(id)
      let changed = !member || !member.connected || member.name !== name
      const next = {
        ...(member ?? player(id, name, false)),
        name,
        connected: true,
      }
      const revision = this.received.get(id) ?? 0
      if (
        !this.state.round &&
        !this.state.final &&
        msg.revision > revision &&
        msg.revision > (this.uploads.get(id)?.revision ?? 0)
      ) {
        if (!msg.parts) {
          this.received.set(id, msg.revision)
          this.pools.delete(id)
          this.uploads.delete(id)
          next.trackCount = 0
          next.ready = true
        } else {
          this.uploads.set(id, {
            revision: msg.revision,
            parts: msg.parts,
            chunks: new Map(),
          })
          next.ready = false
        }
        changed = true
      }
      if (changed)
        this.publish({
          players: member
            ? this.state.players.map((p) => (p === member ? next : p))
            : [...this.state.players, next],
        })
      else if (msg.version !== this.state.version) this.snapshot(id)
      else this.transport.send({ type: 'pong', revision }, id)
    } else if (member?.connected) {
      if (msg.type === 'leave') this.depart(id)
      if (msg.type === 'answer') this.record(id, msg)
      if (msg.type === 'songs') {
        const upload = this.uploads.get(id)
        if (
          !upload ||
          upload.revision !== msg.revision ||
          !Number.isInteger(msg.index) ||
          msg.index < 0 ||
          msg.index >= upload.parts ||
          !Array.isArray(msg.tracks) ||
          msg.tracks.length > batchSize
        )
          return
        upload.chunks.set(
          msg.index,
          msg.tracks.filter((t) => t && mediaUrl(t.previewUrl)).map(cleanTrack),
        )
        if (upload.chunks.size !== upload.parts) return
        const tracks = [...upload.chunks.values()].flat()
        this.pools.set(id, tracks)
        this.uploads.delete(id)
        this.received.set(id, msg.revision)
        this.publish({
          players: this.state.players.map((p) =>
            p === member ? { ...p, ready: true, trackCount: tracks.length } : p,
          ),
        })
      }
    }
  }

  profile(name: string, tracks?: Track[]) {
    this.name = name.trim().slice(0, 22) || 'Player'
    if (tracks) {
      this.pools.set(
        this.id,
        tracks
          .slice(0, maxTracks)
          .filter((t) => mediaUrl(t.previewUrl))
          .map(cleanTrack),
      )
      this.revision = Math.max(Date.now(), this.revision + 1)
    }
    if (this.hosting)
      this.publish({
        players: this.state.players.map((p) =>
          p.peerId === this.id
            ? {
                ...p,
                name: this.name,
                trackCount: this.pools.get(this.id)?.length ?? 0,
              }
            : p,
        ),
      })
    else {
      if (tracks) this.update({ syncing: true })
      this.sync()
    }
  }

  configure(settings: GameSettings) {
    if (this.hosting) this.publish({ settings })
  }

  start() {
    if (!this.hosting || this.state.round) return
    this.rounds = buildMatchRounds(
      this.tracks(this.state.players),
      this.state.settings,
    )
    if (!this.rounds.length) return
    // Freeze the last fully received mix. Pending uploads resume in the lobby.
    this.uploads.clear()
    this.stats = {}
    this.misses = {}
    this.launch(0)
  }

  private launch(roundIndex: number) {
    const planned = this.rounds[roundIndex]
    const startedAt = Date.now()
    const round = {
      ...this.state.settings,
      totalRounds: this.rounds.length,
      startedAt,
      roundIndex,
      snippetUrl: planned.track.previewUrl,
      startOffsetSec: planned.startOffsetSec,
      options: planned.options,
    }
    this.answers = {}
    this.update({ selected: null, localStart: startedAt })
    this.publish({
      round,
      answered: [],
      reveal: null,
      final: null,
      players: roundIndex
        ? this.state.players
        : this.state.players
            .filter((p) => p.connected)
            .map((p) => ({ ...p, ready: true, score: 0, streak: 0 })),
    })
    this.deadline = window.setTimeout(
      () => this.reveal(),
      round.answerTimeSec * 1000 +
        (this.state.players.length > 1 ? deliveryGraceMs : 0),
    )
  }

  choose(choice: string) {
    const { round, reveal, answered } = this.state
    if (
      !round ||
      reveal ||
      this.view.selected ||
      answered.includes(this.id) ||
      Date.now() >= this.view.localStart + round.answerTimeSec * 1000
    )
      return
    const msg: Submission = {
      type: 'answer',
      round: round.options[0].id,
      choice,
    }
    this.update({ selected: choice })
    if (this.hosting) this.record(this.id, msg)
    else {
      this.pending = msg
      this.transport.send(msg, this.host)
    }
  }

  private record(id: string, msg: Submission) {
    const { round, reveal, players } = this.state
    if (
      !round ||
      reveal ||
      this.answers[id] ||
      msg.round !== round.options[0].id ||
      !round.options.some((o) => o.id === msg.choice)
    )
      return
    const elapsedMs = Math.max(0, Date.now() - round.startedAt)
    if (
      elapsedMs >
      round.answerTimeSec * 1000 + (id === this.id ? 0 : deliveryGraceMs)
    )
      return
    this.answers[id] = { choiceId: msg.choice, elapsedMs }
    if (players.every((p) => !p.connected || this.answers[p.peerId]))
      this.reveal()
    else this.publish({ answered: Object.keys(this.answers) })
  }

  private reveal() {
    const { round, players, reveal } = this.state
    if (!round || reveal) return
    window.clearTimeout(this.deadline)
    const { track, correctChoiceId } = this.rounds[round.roundIndex]
    const {
      results,
      nextScores: scores,
      nextStreaks: streaks,
    } = evaluateRoundAnswers({
      players,
      answers: this.answers,
      correctChoiceId,
      answerTimeSec: round.answerTimeSec,
      prevScores: Object.fromEntries(players.map((p) => [p.peerId, p.score])),
      prevStreaks: Object.fromEntries(players.map((p) => [p.peerId, p.streak])),
    })
    const owner = (this.misses[track.ownerPeerId!] ??= {
      name: track.ownerName!,
      misses: 0,
      total: 0,
    })
    for (const r of results) {
      const stat = (this.stats[r.peerId] ??= {
        correctCount: 0,
        bestStreak: 0,
        fastestGuessMs: null,
      })
      owner.total++
      if (!r.correct) {
        owner.misses++
        continue
      }
      stat.correctCount++
      stat.bestStreak = Math.max(stat.bestStreak, r.streak)
      stat.fastestGuessMs = Math.min(
        stat.fastestGuessMs ?? Infinity,
        r.elapsedMs!,
      )
    }
    this.publish({
      reveal: {
        roundIndex: round.roundIndex,
        correctChoiceId,
        track,
        results,
        scores,
        streaks,
      },
      answered: Object.keys(this.answers),
      players: players.map((p) => ({
        ...p,
        score: scores[p.peerId],
        streak: streaks[p.peerId],
      })),
    })
  }

  next() {
    const { round, reveal, players } = this.state
    if (!this.hosting || !round || !reveal) return
    if (round.roundIndex + 1 < this.rounds.length)
      this.launch(round.roundIndex + 1)
    else
      this.publish({
        round: null,
        reveal: null,
        final: buildGameOverPayload(
          players,
          reveal.scores,
          this.stats,
          this.rounds.length,
          this.misses,
        ),
      })
  }

  lobby() {
    if (!this.hosting) return
    window.clearTimeout(this.deadline)
    this.publish({
      round: null,
      final: null,
      reveal: null,
      answered: [],
      players: this.state.players.filter((p) => p.connected),
    })
  }

  close() {
    if (this.closed) return
    this.closed = true
    window.clearInterval(this.ticker)
    window.clearTimeout(this.deadline)
    window.removeEventListener('online', this.retry)
    this.transport.send({ type: 'leave' })
    this.transport.destroy()
  }
}
