import {
  Check,
  Copy,
  Crown,
  Link2,
  LogOut,
  Play,
  Radio,
  Settings2,
  Users,
} from 'lucide-react'
import { useState } from 'react'
import type { GameSettings, PlayerInfo, Track, TransportMode } from '../types'
import { MusicLibraryPanel } from './MusicLibraryPanel'
import { ProviderBadge } from './ProviderBadge'

interface LobbyViewProps {
  roomCode: string
  transportMode: TransportMode
  selfId: string
  isHost: boolean
  players: PlayerInfo[]
  totalPoolCount: number
  settings: GameSettings
  localTracks: Track[]
  onUpdateSettings: (next: GameSettings) => void
  onAddTracks: (tracks: Track[]) => void
  onRemoveTrack: (trackId: string) => void
  onClearTracks: () => void
  onStartGame: () => void
  onOpenManualPairing?: () => void
  onLeaveRoom: () => void
}

export function LobbyView({
  roomCode,
  transportMode,
  selfId,
  isHost,
  players,
  totalPoolCount,
  settings,
  localTracks,
  onUpdateSettings,
  onAddTracks,
  onRemoveTrack,
  onClearTracks,
  onStartGame,
  onOpenManualPairing,
  onLeaveRoom,
}: LobbyViewProps) {
  const [copiedCode, setCopiedCode] = useState(false)
  const [copiedLink, setCopiedLink] = useState(false)

  const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${roomCode}`

  const copyRoomCode = () => {
    void navigator.clipboard.writeText(roomCode)
    setCopiedCode(true)
    window.setTimeout(() => setCopiedCode(false), 1800)
  }

  const copyInviteLink = () => {
    void navigator.clipboard.writeText(inviteUrl)
    setCopiedLink(true)
    window.setTimeout(() => setCopiedLink(false), 1800)
  }

  const canStart = totalPoolCount >= 1

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* Room Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-zinc-800/80 bg-zinc-900/75 p-5 backdrop-blur">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
              <Radio className="h-3 w-3 animate-pulse" />
              {transportMode === 'auto'
                ? 'WebRTC P2P • Serverless Mesh'
                : 'Direct WebRTC • Zero Relay'}
            </span>
            <span className="text-xs text-zinc-400">
              {totalPoolCount} {totalPoolCount === 1 ? 'song' : 'songs'} in
              shared pool
            </span>
          </div>
          <div className="mt-2 flex items-center gap-3">
            <span className="font-mono text-2xl font-bold tracking-[0.2em] text-white">
              {transportMode === 'auto' ? roomCode : 'DIRECT'}
            </span>
            {transportMode === 'auto' && (
              <>
                <button
                  type="button"
                  onClick={copyRoomCode}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
                >
                  {copiedCode ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedCode ? 'Copied' : 'Code'}
                </button>
                <button
                  type="button"
                  onClick={copyInviteLink}
                  className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
                >
                  {copiedLink ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Link2 className="h-3.5 w-3.5" />
                  )}
                  {copiedLink ? 'Invite Link Copied!' : 'Copy Invite Link'}
                </button>
              </>
            )}
            {transportMode === 'manual' && onOpenManualPairing && (
              <button
                type="button"
                onClick={onOpenManualPairing}
                className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
              >
                <Link2 className="h-3.5 w-3.5" />
                {isHost ? 'Pair Another Peer' : 'Complete Pairing'}
              </button>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onLeaveRoom}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950/80 px-3 py-2 text-xs font-medium text-zinc-400 transition hover:border-red-500/40 hover:text-red-300"
        >
          <LogOut className="h-3.5 w-3.5" />
          Leave Room
        </button>
      </div>

      {/* Players & Settings Grid */}
      <div className="grid gap-5 md:grid-cols-5">
        {/* Connected Players */}
        <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/70 p-5 md:col-span-3">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <Users className="h-4 w-4 text-violet-400" />
              Connected Players ({players.length})
            </h2>
            {players.length < 2 && (
              <span className="text-[11px] text-zinc-400">
                Share the invite link to play P2P
              </span>
            )}
          </div>

          <div className="mt-3 space-y-2.5">
            {players.map((p) => (
              <div
                key={p.peerId}
                className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-3.5 py-2.5"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white shadow-inner"
                    style={{ backgroundColor: p.avatarColor }}
                  >
                    {p.name.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-semibold text-zinc-100">
                        {p.name}
                      </span>
                      {p.peerId === selfId && (
                        <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">
                          YOU
                        </span>
                      )}
                      {p.isHost && (
                        <Crown className="h-3.5 w-3.5 text-amber-400" />
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {p.providers.length > 0 ? (
                        p.providers.map((prov) => (
                          <ProviderBadge key={prov} provider={prov} compact />
                        ))
                      ) : (
                        <span className="text-[11px] text-zinc-500">
                          No songs added yet
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-sm font-semibold text-zinc-200">
                    {p.trackCount}
                  </div>
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                    songs
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Game Settings */}
        <div className="flex flex-col justify-between rounded-2xl border border-zinc-800/80 bg-zinc-900/70 p-5 md:col-span-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <Settings2 className="h-4 w-4 text-violet-400" />
              Match Settings
            </h2>

            <div className="mt-4 space-y-4">
              <div>
                <div className="mb-1.5 flex justify-between text-xs">
                  <span className="text-zinc-400">Rounds</span>
                  <span className="font-semibold text-zinc-100">
                    {settings.totalRounds}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {[5, 10, 15, 20].map((val) => (
                    <button
                      key={val}
                      type="button"
                      disabled={!isHost}
                      onClick={() =>
                        onUpdateSettings({ ...settings, totalRounds: val })
                      }
                      className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                        settings.totalRounds === val
                          ? 'bg-violet-600 text-white'
                          : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700 disabled:hover:bg-zinc-800'
                      }`}
                    >
                      {val}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex justify-between text-xs">
                  <span className="text-zinc-400">Snippet Length</span>
                  <span className="font-semibold text-zinc-100">
                    {settings.snippetDurationSec}s
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {[3, 5, 10, 15].map((val) => (
                    <button
                      key={val}
                      type="button"
                      disabled={!isHost}
                      onClick={() =>
                        onUpdateSettings({
                          ...settings,
                          snippetDurationSec: val,
                        })
                      }
                      className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                        settings.snippetDurationSec === val
                          ? 'bg-violet-600 text-white'
                          : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700 disabled:hover:bg-zinc-800'
                      }`}
                    >
                      {val}s
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex justify-between text-xs">
                  <span className="text-zinc-400">Answer Timer</span>
                  <span className="font-semibold text-zinc-100">
                    {settings.answerTimeSec}s
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {[10, 15, 20].map((val) => (
                    <button
                      key={val}
                      type="button"
                      disabled={!isHost}
                      onClick={() =>
                        onUpdateSettings({ ...settings, answerTimeSec: val })
                      }
                      className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                        settings.answerTimeSec === val
                          ? 'bg-violet-600 text-white'
                          : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700 disabled:hover:bg-zinc-800'
                      }`}
                    >
                      {val}s
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6">
            {isHost ? (
              <button
                type="button"
                disabled={!canStart}
                onClick={onStartGame}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-violet-600/25 transition hover:from-violet-500 hover:to-fuchsia-500 disabled:opacity-40"
              >
                <Play className="h-4 w-4 fill-current" />
                {players.length > 1 ? 'Start P2P Match' : 'Start Solo Practice'}
              </button>
            ) : (
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 px-4 py-3 text-center text-xs text-zinc-400">
                Waiting for the Host to start the match...
              </div>
            )}
            {!canStart && (
              <p className="mt-2 text-center text-[11px] text-amber-400">
                Add at least 1 song below to start.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Music Library Panel inside Lobby so anyone can sync/add songs */}
      <MusicLibraryPanel
        tracks={localTracks}
        onAddTracks={onAddTracks}
        onRemoveTrack={onRemoveTrack}
        onClearTracks={onClearTracks}
        activeRoomCode={roomCode}
      />
    </div>
  )
}
