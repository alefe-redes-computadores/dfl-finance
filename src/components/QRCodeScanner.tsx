'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { Html5Qrcode } from 'html5-qrcode'
import { Camera, RefreshCw, X } from 'lucide-react'

interface QRCodeScannerProps {
  onResult: (text: string) => void
  onClose: () => void
}

async function releaseScanner(scanner: Html5Qrcode) {
  try {
    const state = scanner.getState()
    if (state === 2 || state === 3) await scanner.stop()
  } finally {
    await scanner.clear()
  }
}

function cameraMessage(error: unknown): string {
  const name = error && typeof error === 'object' && 'name' in error ? String(error.name) : ''
  const detail = String(error)
  if (/NotAllowedError|PermissionDeniedError|permission denied/i.test(name + detail))
    return 'Acesso à câmera não autorizado. Confira a permissão da câmera nas configurações do dispositivo.'
  if (/NotFoundError|DevicesNotFoundError/i.test(name + detail))
    return 'Nenhuma câmera disponível neste dispositivo.'
  if (/NotReadableError|TrackStartError/i.test(name + detail))
    return 'A câmera está ocupada ou indisponível. Feche outros leitores e tente novamente.'
  return 'Não foi possível iniciar o leitor de QR Code. Tente novamente ou volte ao formulário.'
}

export default function QRCodeScanner({ onResult, onClose }: QRCodeScannerProps) {
  const readerId = 'finance-qr-' + useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const callbacks = useRef({ onResult, onClose })
  callbacks.current = { onResult, onClose }
  const stopRef = useRef<() => void>(() => {})
  const queue = useRef<Promise<void>>(Promise.resolve())
  const [starting, setStarting] = useState(true)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    let delivered = false
    let scanner: Html5Qrcode | null = null
    let release: Promise<void> | null = null
    const cleanup = () => {
      if (!scanner) return Promise.resolve()
      if (!release) release = releaseScanner(scanner).catch(() => undefined)
      return release
    }
    const start = queue.current.then(async () => {
      if (!active) return
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera unavailable')
        scanner = new Html5Qrcode(readerId)
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: (width, height) => {
            const size = Math.max(1, Math.floor(Math.min(width, height, 250) * 0.85))
            return { width: size, height: size }
          } },
          (decodedText) => {
            if (!active || delivered) return
            delivered = true
            active = false
            // Wait for start to settle before stopping, even on a very early decode.
            void start.then(cleanup).then(() => {
              // Ignore an old callback if a newer reader has taken ownership.
              if (stopRef.current !== stop) return
              callbacks.current.onResult(decodedText)
              callbacks.current.onClose()
            })
          },
          () => {}
        )
        if (active) setStarting(false)
      } catch (cause) {
        await cleanup()
        if (active) {
          setError(cameraMessage(cause))
          setStarting(false)
        }
      }
    })
    const stop = () => {
      active = false
      queue.current = start.then(cleanup)
    }
    stopRef.current = stop
    queue.current = start
    return () => {
      stop()
      if (stopRef.current === stop) stopRef.current = () => {}
    }
  }, [attempt, readerId])

  return (
    <div role="dialog" aria-modal="true" aria-label="Escanear QR Code" className="fixed inset-0 z-[300] flex flex-col bg-black text-white">
      <div className="flex items-center justify-between gap-3 p-4">
        <span className="font-bold">Escanear QR Code</span>
        <button type="button" aria-label="Fechar leitor" className="flex min-h-11 min-w-11 items-center justify-center rounded-xl" onClick={() => {
          stopRef.current()
          stopRef.current = () => {}
          callbacks.current.onClose()
        }}><X size={22}/></button>
      </div>
      <div id={readerId} className={error ? 'hidden' : 'min-h-0 flex-1 w-full'} />
      {error ? (
        <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
          <Camera size={32} className="text-slate-400"/>
          <p>{error}</p>
          <button type="button" className="flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-4 font-semibold" onClick={() => { setError(''); setStarting(true); setAttempt(n => n + 1) }}>
            <RefreshCw size={17}/> Tentar novamente
          </button>
        </div>
      ) : starting && <div role="status" className="p-4 text-center text-sm text-white/80">Iniciando câmera...</div>}
    </div>
  )
}
