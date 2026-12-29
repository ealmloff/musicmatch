import { Check, Copy, QrCode, Share2, X } from 'lucide-react'
import QRCode from 'qrcode'
import { useEffect, useState } from 'react'

interface InviteQrModalProps {
  roomCode: string
  inviteUrl: string
  onClose: () => void
}

export function InviteQrModal({
  roomCode,
  inviteUrl,
  onClose,
}: InviteQrModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let active = true
    void QRCode.toDataURL(inviteUrl, {
      width: 240,
      margin: 2,
      color: {
        dark: '#f4f4f5',
        light: '#18181b',
      },
    }).then((url) => {
      if (active) setQrDataUrl(url)
    })
    return () => {
      active = false
    }
  }, [inviteUrl])

  const copyLink = () => {
    void navigator.clipboard.writeText(inviteUrl)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1800)
  }

  const nativeShare = async () => {
    if (!navigator.share) return
    try {
      await navigator.share({
        title: 'Join my SongClash P2P room',
        text: `Guess each other's liked songs with me! Room code: ${roomCode}`,
        url: inviteUrl,
      })
    } catch {
      // User dismissed share sheet
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-900 p-6 text-center shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <QrCode className="h-4 w-4 text-violet-400" />
            Scan to Join Instantly
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-1 text-xs text-zinc-400">
          Friends join this P2P room automatically — no code typing needed.
        </p>

        <div className="mx-auto mt-5 flex h-60 w-60 items-center justify-center overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 p-2">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`QR code for room ${roomCode}`}
              className="h-full w-full rounded-xl"
            />
          ) : (
            <div className="text-xs text-zinc-500">Generating QR...</div>
          )}
        </div>

        <div className="mt-4 font-mono text-xl font-bold tracking-[0.22em] text-white">
          {roomCode}
        </div>

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={copyLink}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-violet-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-violet-500"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            {copied ? 'Link Copied!' : 'Copy Invite Link'}
          </button>
          {typeof navigator !== 'undefined' && 'share' in navigator && (
            <button
              type="button"
              onClick={nativeShare}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800 px-3.5 py-2.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-700"
            >
              <Share2 className="h-3.5 w-3.5" />
              Share
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
