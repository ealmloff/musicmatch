import { ArrowUpRight, LoaderCircle } from 'lucide-react'
import { STARTER_PACKS } from '../services/itunes'

const stickers = [
  <g fill="#ffdf4b" key="pop">
    <path d="M38 6 49 26 73 29 55 46 59 69 37 59 16 70 20 46 4 30 27 26Z" />
    <path d="M30 36v5m14-5v5m-13 6q6 7 12 0" fill="none" />
    <path d="M60 8v10m-5-5h10M8 53v9m-4-5h8" />
  </g>,
  <g key="rap">
    <rect x="19" y="10" width="42" height="22" rx="4" fill="none" />
    <rect x="5" y="23" width="69" height="42" rx="6" fill="#fff9eb" />
    <path d="M12 31h30m7 0h2m7 0h2m6 0h1" />
    <g fill="#171614">
      <circle cx="21" cy="48" r="10" />
      <circle cx="58" cy="48" r="10" />
    </g>
    <path d="M20 48h2m35 0h2" stroke="#fff9eb" />
    <path d="M35 44h9v11h-9z" fill="#ff82b4" />
  </g>,
  <g key="alt">
    <path
      d="M31 24C12-1 60-1 48 24 73 3 85 44 57 41 86 57 48 80 44 53 47 85 6 67 25 48-6 58 1 14 31 24Z"
      fill="#fff9eb"
    />
    <circle cx="39" cy="39" r="14" fill="#ffda39" />
    <path d="M34 34v3m10-3v3m-10 6q6 7 11-1" fill="none" strokeWidth="2.5" />
  </g>,
  <g key="rock">
    <path d="M41 4 16 45h20L25 75l40-46H45L62 4Z" fill="#ff82b4" />
    <path d="M16 10l4 11M6 21l8 6m43 27 10 8m-4-15 11 2" />
  </g>,
]

export function Packs({
  load,
  busy,
}: {
  load: (id: string) => void
  busy: string
}) {
  return (
    <div className="packs">
      {STARTER_PACKS.map((pack, i) => (
        <button
          className={`pack ${['pink', 'blue', 'green', 'yellow'][i]}`}
          key={pack.id}
          disabled={!!busy}
          onClick={() => load(pack.id)}
        >
          <svg
            viewBox="0 0 80 80"
            aria-hidden="true"
            stroke="currentColor"
            strokeWidth="3.5"
            strokeLinejoin="round"
            strokeLinecap="round"
          >
            {stickers[i]}
          </svg>
          <span>{pack.name}</span>
          {busy === pack.id ? (
            <LoaderCircle className="spin" />
          ) : (
            <ArrowUpRight />
          )}
        </button>
      ))}
    </div>
  )
}
