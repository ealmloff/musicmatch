import { useCallback, useEffect, useRef, useState } from 'react'

export interface SnippetPlayerState {
  isPlaying: boolean
  progress: number // 0..1
  autoplayBlocked: boolean
  error: string | null
  volume: number
  setVolume: (v: number) => void
  playSnippet: () => void
  playFullPreview: () => void
  stop: () => void
}

export function useSnippetPlayer(params: {
  url: string | null
  startOffsetSec: number
  durationSec: number
  autoPlayKey: string | null
}): SnippetPlayerState {
  const { url, startOffsetSec, durationSec, autoPlayKey } = params
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const rafRef = useRef<number | null>(null)
  const modeRef = useRef<'snippet' | 'full'>('snippet')
  const volumeRef = useRef<number>(0.85)

  const [isPlaying, setIsPlaying] = useState(false)
  const [progress, setProgress] = useState(0)
  const [autoplayBlocked, setAutoplayBlocked] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [volume, setVolumeState] = useState(0.85)

  const clearLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
  }, [])

  const stop = useCallback(() => {
    clearLoop()
    const audio = audioRef.current
    if (audio) {
      audio.pause()
    }
    setIsPlaying(false)
  }, [clearLoop])

  const setVolume = useCallback((v: number) => {
    const clamped = Math.min(1, Math.max(0, v))
    volumeRef.current = clamped
    setVolumeState(clamped)
    if (audioRef.current) {
      audioRef.current.volume = clamped
    }
  }, [])

  const startPlayback = useCallback(
    (mode: 'snippet' | 'full') => {
      if (!url) return
      clearLoop()
      setError(null)
      setAutoplayBlocked(false)
      modeRef.current = mode

      let audio = audioRef.current
      if (!audio) {
        audio = new Audio()
        audio.preload = 'auto'
        audioRef.current = audio
      }

      if (audio.src !== url) {
        audio.src = url
      }

      const targetStart = mode === 'snippet' ? startOffsetSec : 0
      const targetDuration = mode === 'snippet' ? durationSec : 29

      const beginAtOffset = () => {
        if (!audio) return
        const safeStart =
          Number.isFinite(audio.duration) && audio.duration > 2
            ? Math.min(targetStart, Math.max(0, audio.duration - targetDuration - 0.5))
            : targetStart

        try {
          audio.currentTime = safeStart
        } catch {
          // Ignore seek error before metadata
        }
        audio.volume = volumeRef.current

        const playPromise = audio.play()
        if (playPromise) {
          playPromise
            .then(() => {
              setIsPlaying(true)
              setAutoplayBlocked(false)

              const tick = () => {
                if (!audio || audio.paused) {
                  setIsPlaying(false)
                  return
                }
                const elapsed = Math.max(0, audio.currentTime - safeStart)
                const ratio = Math.min(1, elapsed / targetDuration)
                setProgress(ratio)

                // Smooth fade out over the final 0.35s of a snippet
                if (modeRef.current === 'snippet') {
                  const remaining = targetDuration - elapsed
                  if (remaining <= 0) {
                    audio.pause()
                    audio.volume = volumeRef.current
                    setIsPlaying(false)
                    setProgress(1)
                    return
                  }
                  if (remaining < 0.35) {
                    audio.volume = Math.max(
                      0,
                      volumeRef.current * (remaining / 0.35),
                    )
                  } else if (elapsed < 0.15) {
                    audio.volume = Math.max(
                      0.05,
                      volumeRef.current * (elapsed / 0.15),
                    )
                  } else {
                    audio.volume = volumeRef.current
                  }
                } else if (audio.ended) {
                  setIsPlaying(false)
                  setProgress(1)
                  return
                }

                rafRef.current = requestAnimationFrame(tick)
              }

              rafRef.current = requestAnimationFrame(tick)
            })
            .catch((err: unknown) => {
              const name = err instanceof Error ? err.name : ''
              if (name === 'NotAllowedError') {
                setAutoplayBlocked(true)
              } else {
                setError('Could not play audio preview.')
              }
              setIsPlaying(false)
            })
        }
      }

      if (audio.readyState >= 1) {
        beginAtOffset()
      } else {
        const onMeta = () => {
          audio?.removeEventListener('loadedmetadata', onMeta)
          beginAtOffset()
        }
        const onErr = () => {
          audio?.removeEventListener('error', onErr)
          setError('Audio snippet failed to load.')
          setIsPlaying(false)
        }
        audio.addEventListener('loadedmetadata', onMeta, { once: true })
        audio.addEventListener('error', onErr, { once: true })
        audio.load()
      }
    },
    [url, startOffsetSec, durationSec, clearLoop],
  )

  const playSnippet = useCallback(
    () => startPlayback('snippet'),
    [startPlayback],
  )
  const playFullPreview = useCallback(
    () => startPlayback('full'),
    [startPlayback],
  )

  // Auto-play whenever a new round starts
  useEffect(() => {
    if (!url || !autoPlayKey) {
      const timer=window.setTimeout(stop,0)
      return ()=>window.clearTimeout(timer)
    }
    const timer = window.setTimeout(() => {
      setProgress(0)
      startPlayback('snippet')
    }, 0)
    return () => {
      window.clearTimeout(timer)
      clearLoop()
      audioRef.current?.pause()
    }
  }, [url, autoPlayKey, startPlayback, clearLoop, stop])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      clearLoop()
      if (audioRef.current) {
        audioRef.current.pause()
        audioRef.current.src = ''
      }
    }
  }, [clearLoop])

  return {
    isPlaying,
    progress,
    autoplayBlocked,
    error,
    volume,
    setVolume,
    playSnippet,
    playFullPreview,
    stop,
  }
}
