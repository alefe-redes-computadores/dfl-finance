'use client'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowUpRight, Mic, MicOff, RefreshCcw, Search, Sparkles } from 'lucide-react'
import { CONTEXTUAL_COMMAND, safeContextualRoute, type ContextualCommandScope, type ContextualShortcut } from '@/lib/contextualCommand'
import { stageContextualSearchQuery } from '@/lib/contextualSearchHandoff'
import { stageCommandHubScope } from '@/lib/financialCommandHub'
import { useHapticFeedback } from '@/hooks/useHapticFeedback'
import { useFinancialSpeech } from '@/hooks/useFinancialSpeech'
import { stageFinancialVoiceTranscript } from '@/lib/voiceHandoff'
import ContextualInsightCard from './ContextualInsightCard'
import { FinanceActionDock } from './FinanceActionDock'

/** Entrada de intencao por contexto. Voz e lancamentos continuam nos fluxos existentes. */
export default function ContextualCommandBar({ scope }: { scope: ContextualCommandScope }) {
  const router = useRouter()
  const { vibrate } = useHapticFeedback()
  const { status: voiceStatus, notice: voiceNotice, transcript: voiceTranscript, start: startVoice, cancel: cancelVoice } = useFinancialSpeech()
  const config = CONTEXTUAL_COMMAND[scope]
  const [shown, setShown] = useState(true)
  const [animate, setAnimate] = useState(false)
  const [position, setPosition] = useState(0)
  const [letters, setLetters] = useState(0)
  const [pageActive, setPageActive] = useState(true)
  const exampleScopeRef = useRef('')
  // R429: cada nova abertura inicia em outro trio, sem salvar frases do usuario.
  useEffect(() => {
    if (exampleScopeRef.current === scope) return
    exampleScopeRef.current = scope
    const total = config.examples.length
    if (!total) return
    const key = `dfl.finance.command.examples.r429:${scope}`
    let offset = 0
    try {
      const raw = window.sessionStorage.getItem(key)
      const saved = raw === null ? 0 : Number(raw)
      offset = Number.isSafeInteger(saved) && saved >= 0 ? saved % total : 0
      window.sessionStorage.setItem(key, String((offset + 3) % total))
    } catch { /* Navegacao segue funcional sem storage. */ }
    setPosition(offset)
    setLetters(0)
  }, [scope, config.examples.length])
  useEffect(() => {
    const onVisibility = () => setPageActive(document.visibilityState !== 'hidden')
    onVisibility()
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') { setAnimate(false); return }
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setAnimate(!media.matches)
    update()
    media.addEventListener?.('change', update)
    return () => media.removeEventListener?.('change', update)
  }, [])
  useEffect(() => {
    if (!animate || !shown || !pageActive || !config.examples.length || voiceStatus === 'listening' || voiceStatus === 'processing') return
    const example = config.examples[position] || config.examples[0] || ''
    const complete = letters >= example.length
    const timer = window.setTimeout(() => {
      if (complete) { setLetters(0); setPosition(current => (current + 1) % config.examples.length) }
      else setLetters(current => current + 1)
    }, complete ? 3000 : 63)
    return () => window.clearTimeout(timer)
  }, [animate, shown, pageActive, letters, position, config, voiceStatus])

  useEffect(() => {
    if (!voiceTranscript) return
    if (!stageFinancialVoiceTranscript(voiceTranscript)) return
    stageCommandHubScope(scope, true)
    router.push('/search?voice=1')
  }, [voiceTranscript, scope, router])

  function openSearch() { stageCommandHubScope(scope, false, true); vibrate([6]); router.push('/search') }
  function openVoice() {
    vibrate([6])
    if (voiceStatus === 'listening') { cancelVoice(); return }
    if (voiceStatus === 'processing') return
    // Acesso ao microfone somente pelo clique explicito, nao ao montar a pagina.
    void startVoice()
  }
  function openShortcut(item: ContextualShortcut) {
    const destination = safeContextualRoute(item)
    if (!destination) return
    if (item.kind === 'search') {
      if (!stageContextualSearchQuery(item.value)) return
      // A busca aberta por atalho tambem sabe de qual tela veio.
      stageCommandHubScope(scope, false)
    }
    vibrate([6])
    router.push(destination)
  }

  return (
    <>
    <div className={`mb-3 w-full transition-[opacity,transform] duration-300 motion-reduce:transition-none ${shown ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0'}`}>
      <div className={`dfl-command-frame ${pageActive ? '' : 'dfl-command-frame-paused'}`}>
        <div className="dfl-command-shell">
          <div className="mb-1 flex items-center gap-1.5 px-0.5">
            <Sparkles size={13} className="text-emerald-600 dark:text-[#50C9A0]" aria-hidden="true" />
            <span className="text-[10px] font-semibold uppercase tracking-[0.10em] text-emerald-700 dark:text-[#50C9A0]">{config.eyebrow}</span>
            <span className="ml-auto text-[10px] font-medium text-slate-400 dark:text-slate-500">Buscar · agir · navegar</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={openSearch} aria-label="Abrir Busca Inteligente do Certim"
              className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-xl px-2 text-left transition-colors hover:bg-slate-100/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-teal-500 active:scale-[0.99] dark:hover:bg-slate-800/90">
              <Search size={18} className="shrink-0 text-emerald-600 dark:text-[#50C9A0]" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-slate-600 dark:text-slate-300" aria-hidden="true">
                {animate && shown ? (config.examples[position] || config.examples[0] || '').slice(0, letters) || '\u00a0' : (config.examples[0] || 'Buscar nas finanças')}
                {animate && shown && <span className="dfl-command-caret" aria-hidden="true">|</span>}
              </span>
              <ArrowUpRight size={15} className="shrink-0 text-slate-400" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => {
              vibrate([4])
              setLetters(0)
              setPosition(current => config.examples.length ? (current + 1) % config.examples.length : 0)
            }} disabled={config.examples.length < 2} aria-label="Mostrar outro exemplo do Certim"
              className="flex h-9 w-8 shrink-0 items-center justify-center rounded-xl text-slate-400 transition active:scale-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-500 dark:text-slate-500">
              <RefreshCcw size={14} aria-hidden="true" />
            </button>
            <button type="button" onClick={openVoice}
              aria-label={voiceStatus === 'listening' ? 'Parar comando de voz' : 'Falar com o Certim'}
              aria-pressed={voiceStatus === 'listening'}
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-500 ${voiceStatus === 'listening' ? 'bg-rose-500 text-white motion-safe:animate-pulse' : 'bg-emerald-50 text-emerald-700 dark:bg-[#50C9A0]/15 dark:text-[#50C9A0]'}`}>
              {voiceStatus === 'listening' ? <MicOff size={17} aria-hidden="true" /> : <Mic size={17} aria-hidden="true" />}
            </button>
          </div>
          {voiceNotice && (
            <div role="status" aria-live="polite" className="mt-1.5 flex items-center gap-2 rounded-xl bg-teal-50/75 px-2.5 py-2 text-[11px] text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <span className="min-w-0 flex-1">{voiceNotice}</span>
              <button type="button" onClick={() => { cancelVoice(); openSearch() }}
                className="min-h-9 shrink-0 rounded-lg px-2 font-semibold text-teal-700 underline underline-offset-2 dark:text-teal-300">Digitar</button>
            </div>
          )}
          <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="Atalhos contextuais">
            {config.shortcuts.map(shortcut => (
              <button key={shortcut.label} type="button" onClick={() => openShortcut(shortcut)}
                className="rounded-full border border-slate-200/80 bg-slate-50 px-2.5 py-1.5 text-[10.5px] font-semibold text-slate-600 transition active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {shortcut.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
    {['home', 'transactions', 'analysis'].includes(scope) && <FinanceActionDock />}
    <ContextualInsightCard scope={scope} />
    </>
  )
}
