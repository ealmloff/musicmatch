import { useEffect, useState } from 'react'
import type { ManualWebRtcController } from '../p2p/manualWebRtcTransport'
import { Dialog } from './Dialog'

export function ManualWebRtcModal({
  role,
  controller,
  onClose,
}: {
  role: 'host' | 'guest'
  controller: ManualWebRtcController
  onClose: () => void
}) {
  const [input, setInput] = useState('')
  const [output, setOutput] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const hosting = role === 'host'
  const generate = hosting && !output
  useEffect(
    () => controller.transport.onPeerJoin(onClose),
    [controller, onClose],
  )

  async function pair() {
    setBusy(true)
    setStatus('')
    try {
      if (generate) setOutput(await controller.createOffer())
      else if (hosting) {
        await controller.acceptAnswer(input)
        setStatus('Waiting for the direct connection…')
        setOutput('')
      } else setOutput(await controller.acceptOfferAndCreateAnswer(input))
      setInput('')
    } catch {
      setStatus('Pairing failed. Exchange a fresh offer and answer.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog title="Direct pairing" close={onClose}>
      <p>
        Exchange these codes privately. If a direct connection fails, use a
        regular room instead.
      </p>
      {output && (
        <>
          <label>
            Send this {hosting ? 'offer' : 'answer'} to your friend
            <textarea
              readOnly
              rows={3}
              value={output}
              onFocus={(e) => e.target.select()}
            />
          </label>
          <button
            className="link"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(output)
                setStatus('Copied!')
              } catch {
                setStatus('Select and copy the code above.')
              }
            }}
          >
            Copy code
          </button>
        </>
      )}
      {!generate && (
        <label>
          Paste their {hosting ? 'answer' : 'offer'}
          <textarea
            rows={3}
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
        </label>
      )}
      <button
        className="btn yellow"
        disabled={busy || (!generate && !input.trim())}
        onClick={pair}
      >
        {busy
          ? 'Pairing…'
          : generate
            ? 'Create offer'
            : hosting
              ? 'Connect'
              : 'Create answer'}
      </button>
      <p role="status">{status}</p>
    </Dialog>
  )
}
