import { Check, Copy, Link2, Loader2, X } from 'lucide-react'
import { useState } from 'react'
import type { ManualWebRtcController } from '../p2p/manualWebRtcTransport'

interface ManualWebRtcModalProps {
  role: 'host' | 'guest'
  controller: ManualWebRtcController
  onClose: () => void
}

export function ManualWebRtcModal({
  role,
  controller,
  onClose,
}: ManualWebRtcModalProps) {
  const [offerCode, setOfferCode] = useState('')
  const [answerCode, setAnswerCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [connectedMsg, setConnectedMsg] = useState<string | null>(null)

  const handleGenerateOffer = async () => {
    setBusy(true)
    setError(null)
    try {
      const code = await controller.createOffer()
      setOfferCode(code)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create offer.')
    } finally {
      setBusy(false)
    }
  }

  const handleAcceptAnswer = async () => {
    setBusy(true)
    setError(null)
    try {
      await controller.acceptAnswer(answerCode)
      setConnectedMsg('Peer connected! You can close this window or pair another peer.')
      setOfferCode('')
      setAnswerCode('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid answer code.')
    } finally {
      setBusy(false)
    }
  }

  const handleAcceptOffer = async () => {
    setBusy(true)
    setError(null)
    try {
      const ans = await controller.acceptOfferAndCreateAnswer(offerCode)
      setAnswerCode(ans)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid offer code.')
    } finally {
      setBusy(false)
    }
  }

  const copyText = (text: string) => {
    void navigator.clipboard.writeText(text)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1600)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-zinc-900 p-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-base font-semibold text-zinc-100">
            <Link2 className="h-4 w-4 text-violet-400" />
            Direct WebRTC Pairing (Zero Signaling Relays)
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
          {role === 'host'
            ? 'Step 1: Generate an Offer code and send it to your friend. Step 2: Paste their Answer code back here.'
            : 'Step 1: Paste the Host Offer code below. Step 2: Copy the generated Answer code and send it back to the Host.'}
        </p>

        {role === 'host' ? (
          <div className="mt-4 space-y-3">
            <button
              type="button"
              disabled={busy}
              onClick={handleGenerateOffer}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-violet-600 px-3 py-2 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {offerCode ? 'Regenerate Offer Code' : '1. Generate Offer Code'}
            </button>

            {offerCode && (
              <div>
                <div className="mb-1 flex items-center justify-between text-xs text-zinc-400">
                  <span>Send this Offer code to your friend:</span>
                  <button
                    type="button"
                    onClick={() => copyText(offerCode)}
                    className="inline-flex items-center gap-1 text-violet-400 hover:text-violet-300"
                  >
                    {copied ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    {copied ? 'Copied' : 'Copy Offer'}
                  </button>
                </div>
                <textarea
                  readOnly
                  rows={3}
                  value={offerCode}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 p-2 font-mono text-[10px] text-zinc-300"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs text-zinc-400">
                2. Paste Friend&apos;s Answer Code:
              </label>
              <textarea
                rows={3}
                value={answerCode}
                onChange={(e) => setAnswerCode(e.target.value)}
                placeholder="Paste answer code here..."
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 p-2 font-mono text-[10px] text-zinc-200 focus:border-violet-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={busy || !answerCode.trim() || !offerCode}
                onClick={handleAcceptAnswer}
                className="mt-2 w-full rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                Connect Peer
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">
                1. Paste Host&apos;s Offer Code:
              </label>
              <textarea
                rows={3}
                value={offerCode}
                onChange={(e) => setOfferCode(e.target.value)}
                placeholder="Paste offer code here..."
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 p-2 font-mono text-[10px] text-zinc-200 focus:border-violet-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={busy || !offerCode.trim()}
                onClick={handleAcceptOffer}
                className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-violet-600 px-3 py-2 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
              >
                {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Generate Answer Code
              </button>
            </div>

            {answerCode && (
              <div>
                <div className="mb-1 flex items-center justify-between text-xs text-zinc-400">
                  <span>2. Send this Answer code back to Host:</span>
                  <button
                    type="button"
                    onClick={() => copyText(answerCode)}
                    className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300"
                  >
                    {copied ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    {copied ? 'Copied' : 'Copy Answer'}
                  </button>
                </div>
                <textarea
                  readOnly
                  rows={3}
                  value={answerCode}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 p-2 font-mono text-[10px] text-zinc-300"
                />
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="mt-3 rounded-lg border border-red-500/30 bg-red-950/30 px-3 py-2 text-xs text-red-300">
            {error}
          </div>
        )}
        {connectedMsg && (
          <div className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-300">
            {connectedMsg}
          </div>
        )}
      </div>
    </div>
  )
}
