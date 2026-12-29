import type { MusicProvider } from '../types'

const CONFIG: Record<
  MusicProvider,
  { label: string; className: string; dot: string }
> = {
  spotify: {
    label: 'Spotify',
    className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    dot: 'bg-emerald-400',
  },
  apple: {
    label: 'Apple Music',
    className: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    dot: 'bg-rose-400',
  },
  itunes: {
    label: 'iTunes',
    className: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
    dot: 'bg-violet-400',
  },
}

export function ProviderBadge({
  provider,
  compact = false,
}: {
  provider: MusicProvider
  compact?: boolean
}) {
  const cfg = CONFIG[provider]
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-medium ${
        compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-0.5 text-xs'
      } ${cfg.className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} />
      {cfg.label}
    </span>
  )
}
