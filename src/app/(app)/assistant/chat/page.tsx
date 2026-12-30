// src/app/(app)/assistant/chat/page.tsx
'use client'

import PageHeader from '@/components/PageHeader'

import {
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  useRouter,
  useSearchParams,
} from 'next/navigation'
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronLeft,
  Info,
  Loader2,
  MessageSquare,
  RefreshCw,
  Send,
  Trash2,
  User,
  X,
  Sparkles,
} from 'lucide-react'
import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'

import ContextToggle, {
  useContext_,
} from '@/components/ContextToggle'
import AssistantMessageContent from '@/components/assistant/AssistantMessageContent'
import { useToast } from '@/contexts/ToastContext'
import { useHapticFeedback } from '@/hooks/useHapticFeedback'
import { useLocalData } from '@/hooks/useLocalData'
import { useUserSettings } from '@/hooks/useUserSettings'
import { addToSyncQueue, db } from '@/lib/db'
import { useAuth } from '@/lib/hooks/useAuth'
import { resolveApiUrl } from '@/lib/runtime/apiUrl'
import { consumeAssistantQuestionHandoff } from '@/lib/assistantChatHandoff'
import {
  buildFinancialIntelligence,
  buildFinancialSuggestedQuestions,
  selectFinancialInsights,
} from '@/lib/financial-intelligence'
import {
  AssistantChatError,
  streamChatMessage,
  type AssistantErrorCode,
  type FinancialAssistantContext,
} from '@/lib/services/chatService'
import {
  answerFinancialReadOnlyQuestion,
  interpretFinancialReadOnlyQuestion,
  solveCertimLocalFallback,
  replayCertimContinuation,
  detectLocalFinancialIntentGuard,
} from '@/lib/financialReadOnlyQuestions'

interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  created_at: string
  type?: 'text' | 'insight' | 'suggestion'
  sync_status?: 'pending' | 'failed' | 'synced'
}
function AssistantChatContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { user } = useAuth()
  const { context, appMode } = useContext_()

  const effectiveContext =
    appMode === 'personal_only'
      ? 'personal'
      : context

  const { showToast } = useToast()

  const {
    vibrate,
    success,
    error: errorHaptic,
  } = useHapticFeedback()

  const {
    settings: assistantSettings,
  } = useUserSettings()

  const [providerAvailable, setProviderAvailable] = useState(false)
  useEffect(() => {
    if (!assistantSettings?.preferences.ai_enabled) { setProviderAvailable(false); return }
    const controller = new AbortController()
    setProviderAvailable(false)
    Promise.resolve().then(() => fetch(resolveApiUrl('/api/assistant/chat'), {
      signal: controller.signal, cache: 'no-store',
    })).then(async response => response.ok && (await response.json()).available === true)
      .then(available => { if (!controller.signal.aborted) setProviderAvailable(available) })
      .catch(() => { if (!controller.signal.aborted) setProviderAvailable(false) })
    return () => controller.abort()
  }, [assistantSettings?.preferences.ai_enabled])
  const aiEnabled = Boolean(assistantSettings?.preferences.ai_enabled && providerAvailable)

  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(true)
  const [isSending, setIsSending] = useState(false)
  const sendFlight = useRef(false)
  const [sendNotice, setSendNotice] = useState<string | null>(null)
  const activeScope = useRef('')
  activeScope.current = `${user?.id || ''}:${effectiveContext}`
  const [streamingContent, setStreamingContent] = useState('')
  const [processingStage, setProcessingStage] = useState<
    'idle' | 'preparing' | 'connecting' | 'generating' | 'streaming' | 'finalizing'
  >('idle')
  const [failedRequest, setFailedRequest] = useState(false)
  const [requestError, setRequestError] = useState<{
    code: AssistantErrorCode
    title: string
    message: string
    retryable: boolean
    partialText: string
  } | null>(null)
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [showClearSheet, setShowClearSheet] = useState(false)

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const seededQueryRef = useRef<string | null>(null)

  const sessionTitle = `Assistente:${effectiveContext}`

  const { data: localSessions = [] } = useLocalData({
    table: 'chat_sessions',
  })

  const { data: localMessages = [] } = useLocalData({
    table: 'chat_history',
    filters: {
      session_id: sessionId || '',
    },
  })

  const tx = useLocalData({
    table: 'transactions',
    filters: {
      context: effectiveContext,
    },
  })

  const accounts = useLocalData({
    table: 'accounts',
    filters: {
      context: effectiveContext,
    },
  })

  const categories = useLocalData({
    table: 'categories',
    filters: {
      context: effectiveContext,
    },
  })

  const debts = useLocalData({
    table: 'debts',
    filters: {
      context: effectiveContext,
    },
  })

  const subscriptions = useLocalData({
    table: 'subscriptions',
    filters: {
      context: effectiveContext,
    },
  })

  const budgets = useLocalData({
    table: 'budgets',
    filters: {
      context: effectiveContext,
    },
  })

  const goals = useLocalData({
    table: 'goals',
    filters: {
      context: effectiveContext,
    },
  })

  const loans = useLocalData({
    table: 'loans',
    filters: {
      context: effectiveContext,
    },
  })

  const financings = useLocalData({
    table: 'financings',
    filters: {
      context: effectiveContext,
    },
  })

  const creditCards = useLocalData({
    table: 'credit_cards',
    filters: {
      context: effectiveContext,
    },
  })

  const creditInvoices = useLocalData({
    table: 'credit_invoices',
    filters: {
      context: effectiveContext,
    },
  })

  const intelligence = useMemo(
    () =>
      buildFinancialIntelligence({
        context: effectiveContext,
        transactions: tx.data as any[],
        accounts: accounts.data as any[],
        categories: categories.data as any[],
        debts: debts.data as any[],
        subscriptions: subscriptions.data as any[],
        budgets: budgets.data as any[],
        goals: goals.data as any[],
        loans: loans.data as any[],
        financings: financings.data as any[],
        creditCards: creditCards.data as any[],
        creditInvoices: creditInvoices.data as any[],
      }),
    [
      effectiveContext,
      tx.data,
      accounts.data,
      categories.data,
      debts.data,
      subscriptions.data,
      budgets.data,
      goals.data,
      loans.data,
      financings.data,
      creditCards.data,
      creditInvoices.data,
    ]
  )

  const suggestedQuestions = useMemo(
    () =>
      buildFinancialSuggestedQuestions(
        intelligence,
        4
      ),
    [intelligence]
  )

  const financialContext = useMemo<FinancialAssistantContext>(
    () => ({
      context: effectiveContext,
      generatedAt: intelligence.generatedAt,
      snapshot: intelligence.snapshot,
      insights: selectFinancialInsights(
        intelligence,
        { limit: 8 }
      ),
      suggestedQuestions,
    }),
    [
      effectiveContext,
      intelligence,
      suggestedQuestions,
    ]
  )

  useEffect(() => {
    setMessages([])
    setSessionId(null)
    setFailedRequest(false)
    setRequestError(null)
    setStreamingContent('')
    setProcessingStage('idle')
    setSendNotice(null)
  }, [user?.id, sessionTitle])

  useEffect(() => {
    if (!user?.id) return
    const sessions = (localSessions as any[])
      .filter(session => session.user_id === user.id && session.status === 'active' && session.title === sessionTitle)
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
    if (sessions[0]?.id) setSessionId(sessions[0].id)
    setLoading(false)
  }, [user?.id, localSessions, sessionTitle])

  useEffect(() => {
    if (!sessionId) {
      setMessages([])
      return
    }
    const sorted =
      (localMessages as any[])
        .filter((msg) => msg && msg.session_id === sessionId && msg.user_id === user?.id)
        .map(msg => ({...msg, role:msg.role === 'model' ? 'assistant' : msg.role}))
        .sort(
          (a, b) =>
            String(a.created_at || '').localeCompare(
              String(b.created_at || '')
            )
        )

    setMessages(
      sorted as Message[]
    )
  }, [localMessages, sessionId, user?.id])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: 'smooth',
    })
  }, [
    messages,
    streamingContent,
    isSending,
    failedRequest,
  ])

  useEffect(() => {
    const query =
      searchParams.get('q')?.trim()

    if (
      query &&
      seededQueryRef.current !== query
    ) {
      seededQueryRef.current = query
      setInput(query)
    }
  }, [
    searchParams,
  ])

  // Recebe somente perguntas transferidas explicitamente pelo DFL Comando.
  // A frase fica editavel; nunca dispara envio automatico nem substitui link ?q.
  useEffect(() => {
    if (!user?.id) return
    const incoming = consumeAssistantQuestionHandoff(user.id, effectiveContext)
    if (incoming && !searchParams.get('q')) {
      seededQueryRef.current = incoming
      setInput(incoming)
    }
  }, [user?.id, effectiveContext, searchParams])

  const persistMessage = async (
    ...payloads: Record<string, any>[]
  ) => {
    if (!user?.id) {
      throw new Error(
        'Usuário não identificado.'
      )
    }

    await db.transaction(
      'rw',
      db.table('chat_history'),
      db.syncQueue,
      async () => {
        for (const payload of payloads) {
          if (payload.user_id !== user.id) throw new Error('Conta da conversa alterada.')
          await db.table('chat_history').add(payload)
          await addToSyncQueue(user.id, 'chat_history', 'create', payload.id, payload)
        }
      }
    )
  }

  const ensureSession = async () => {
    if (!user?.id) {
      throw new Error(
        'Usuário não identificado.'
      )
    }

    if (sessionId) {
      const existing = await db.chat_sessions.get(sessionId)
      if (existing && existing.user_id === user.id && existing.title === sessionTitle && existing.status === 'active') return sessionId
    }

    const existing = await db.chat_sessions.where('user_id').equals(user.id).filter(row => row.title === sessionTitle && row.status === 'active').toArray()
    if (existing.length) {
      const latest = existing.sort((a,b)=>b.created_at.localeCompare(a.created_at))[0]
      setSessionId(latest.id)
      return latest.id
    }
    const id = crypto.randomUUID()
    const now = new Date().toISOString()

    const payload = {
      id,
      user_id: user.id,
      title: sessionTitle,
      status: 'active',
      created_at: now,
      updated_at: now,
      sync_status: 'pending',
      sync_attempts: 0,
    }

    await db.transaction(
      'rw',
      db.table('chat_sessions'),
      db.syncQueue,
      async () => {
        await db
          .table('chat_sessions')
          .add(payload)

        await addToSyncQueue(
          user.id,
          'chat_sessions',
          'create',
          id,
          payload
        )
      }
    )

    setSessionId(id)

    return id
  }

  const requestAssistant = async (
    history: Message[],
    currentSessionId: string
  ) => {
    // Pintura do streaming limitada a aproximadamente 12 fps.
    // Nenhum fragmento é descartado da resposta persistida pelo servidor.
    let lastStreamPaint = 0
    setIsSending(true)
    setFailedRequest(false)
    setRequestError(null)
    setStreamingContent('')
    setProcessingStage('preparing')

    const requestScope = activeScope.current
    try {
      const response =
        await streamChatMessage(
          history.map(
            (message) => ({
              role: message.role,
              content: message.content,
            })
          ),
          financialContext,
          (fullText) => {
            if(activeScope.current!==requestScope)return
            const now = Date.now()
            if (now - lastStreamPaint >= 85 || fullText.length <= 50) {
              lastStreamPaint = now
              setStreamingContent(fullText)
            }
          },
          (stage) => {
            setProcessingStage(stage)
          }
        )

      setProcessingStage('finalizing')

      const assistantPayload = {
        id: crypto.randomUUID(),
        user_id: user!.id,
        session_id: currentSessionId,
        context: effectiveContext,
        role: 'assistant' as const,
        content: response,
        type: 'text',
        created_at: new Date().toISOString(),
        sync_status: 'pending',
        sync_attempts: 0,
      }

      await persistMessage(
        assistantPayload
      )

      if(activeScope.current!==requestScope)return
      setStreamingContent('')

      setMessages(
        (current) => [
          ...current,
          assistantPayload as Message,
        ]
      )

      success()
      setProcessingStage('idle')
    } catch (error: any) {
      const typed =
        error instanceof AssistantChatError
          ? error
          : new AssistantChatError(
              'unknown',
              error?.message ||
                'Erro ao consultar o assistente.'
            )

      const errorCopy: Record<
        AssistantErrorCode,
        { title: string; message: string }
      > = {
        auth: {
          title: 'Sessão expirada',
          message: 'Entre novamente para continuar usando o Assistente.',
        },
        connect_timeout: {
          title: 'Demorou para conectar',
          message: 'O provedor não iniciou a resposta dentro do tempo esperado.',
        },
        stream_idle: {
          title: 'A resposta parou no caminho',
          message: 'O provedor ficou tempo demais sem enviar novos dados.',
        },
        stream_timeout: {
          title: 'A resposta demorou demais',
          message: 'A geração ultrapassou o limite de segurança desta tentativa.',
        },
        provider: {
          title: 'Gemini interrompeu a resposta',
          message: 'O provedor encerrou esta tentativa antes da conclusão.',
        },
        truncated: {
          title: 'A resposta ficou incompleta',
          message: 'O limite de geração foi atingido antes de a resposta terminar.',
        },
        invalid_response: {
          title: 'Resposta inválida',
          message: 'O provedor encerrou a resposta em um formato inesperado.',
        },
        empty_response: {
          title: 'Resposta vazia',
          message: 'O provedor respondeu, mas não devolveu conteúdo útil.',
        },
        network: {
          title: 'Falha na conexão',
          message: 'Não foi possível comunicar com o servidor do Assistente.',
        },
        unknown: {
          title: 'Não consegui concluir',
          message: 'Ocorreu um erro inesperado nesta tentativa.',
        },
      }

      const unavailable = /não configurado|not configured/i.test(typed.message)
      if (unavailable) setProviderAvailable(false)
      const copy = unavailable ? {title: 'Certim local disponível', message: 'Consultas locais continuam disponíveis sem IA externa.'} : errorCopy[typed.code] || errorCopy.unknown

      setStreamingContent('')
      setFailedRequest(true)
      setRequestError({
        code: typed.code,
        title: copy.title,
        message: unavailable ? copy.message : typed.message || copy.message,
        retryable: unavailable ? false : typed.retryable,
        partialText: typed.partialText,
      })

      errorHaptic()
      showToast(copy.title, 'error')
    } finally {
      setIsSending(false)
      setProcessingStage('idle')
      inputRef.current?.focus()
    }
  }

  const handleSend = async () => {
    if (
      !input.trim() ||
      sendFlight.current ||
      !user?.id
    ) {
      return
    }

    // Local answers must not mistake a still-hydrating scope for zero records.
    if (tx.loading || categories.loading || accounts.loading || creditCards.loading || creditInvoices.loading || debts.loading || loans.loading || financings.loading || subscriptions.loading) {
      setSendNotice('Os dados deste contexto ainda estão carregando. Sua pergunta não foi enviada; tente novamente em instantes.')
      return
    }

    const userMessage = input.trim()
    const sendScope = activeScope.current
    sendFlight.current = true
    setSendNotice(null)
    setIsSending(true)
    try {
      const currentSessionId = await ensureSession()
      if (activeScope.current !== sendScope) return
      const priorRows = await db.chat_history.where('[user_id+session_id]').equals([user.id,currentSessionId]).toArray()
      const priorTurns = priorRows.filter(message => message.role === 'user' && message.user_id === user.id).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))).map(message => message.content)
      const queryRef = new Date()
      const query = replayCertimContinuation(userMessage, priorTurns, queryRef, [...(categories.data||[]),...(accounts.data||[])])
      const intentGuard = detectLocalFinancialIntentGuard(query, (categories.data || []) as any[])
      const localQuestion = intentGuard.isCompound || intentGuard.wantsProjection
        ? null
        : interpretFinancialReadOnlyQuestion(query, queryRef)
      const localFallback = solveCertimLocalFallback(query, {
            context: effectiveContext as 'dfl' | 'personal',
            transactions: (tx.data || []) as any[],
            categories: (categories.data || []) as any[],
            accounts: (accounts.data || []) as any[],
            creditCards: (creditCards.data || []) as any[],
            creditInvoices: (creditInvoices.data || []) as any[],
            commitments: {debts: debts.data as any[], loans: loans.data as any[], financings: financings.data as any[], subscriptions: subscriptions.data as any[]},
            reference: queryRef,
          })

      setFailedRequest(false)
      setRequestError(null)
      vibrate([8])

      const userPayload = {
        id: crypto.randomUUID(),
        user_id: user.id,
        session_id: currentSessionId,
        context: effectiveContext,
        role: 'user' as const,
        content: userMessage,
        created_at: new Date().toISOString(),
        sync_status: 'pending',
        sync_attempts: 0,
      }

      const history = [
        ...priorRows.filter(row => row.user_id === user.id && row.session_id === currentSessionId).sort((a,b) => String(a.created_at).localeCompare(String(b.created_at))).map(row=>({...row,role:String(row.role)==='model'?'assistant':row.role})),
        userPayload,
      ] as Message[]

      if (localQuestion || localFallback || !aiEnabled) {
        const brl = (v: number) =>
          `R$ ${(Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        let lines: string[] = []
        if (localQuestion && !localFallback) {
          const answer = answerFinancialReadOnlyQuestion(
            localQuestion,
            (tx.data || []) as any[],
            (categories.data || []) as any[],
            effectiveContext as 'dfl' | 'personal'
          )
          lines = [`**${answer.title}** (${effectiveContext === 'dfl' ? 'Empresa' : 'Pessoal'})`, answer.detail]
          if (answer.state === 'ready') {
            if (answer.breakdown && answer.breakdown.length > 0) {
              lines.push('')
              lines.push(`Total de despesas ${answer.pendingCardCount ? 'por competência' : 'realizadas'}: **${brl(answer.expense)}** (${answer.count} lançamento${answer.count === 1 ? '' : 's'}).`)
              for (const item of answer.breakdown) {
                lines.push(`- ${item.name}: **${brl(item.amount)}** (${item.count})`)
              }
            } else if (localQuestion.kind === 'projection') {
              lines.push('')
              lines.push(`- Despesas projetadas (estimativa): **${brl(answer.expense)}**`)
              lines.push(`- Receitas projetadas (estimativa): **${brl(answer.income)}**`)
              lines.push(`- Resultado líquido projetado (estimativa): **${brl(answer.net)}**`)
              lines.push(`- Base: ${answer.count} lançamento${answer.count === 1 ? '' : 's'} realizado${answer.count === 1 ? '' : 's'} local${answer.count === 1 ? '' : 'is'}.`)
            } else if (localQuestion.kind === 'income') {
              lines.push('')
              lines.push(`Total de receitas: **${brl(answer.income)}** (${answer.count} lançamento${answer.count === 1 ? '' : 's'}).`)
            } else if (localQuestion.kind === 'flow') {
              lines.push('')
              lines.push(`- Receitas: **${brl(answer.income)}**`)
              lines.push(`- Despesas: **${brl(answer.expense)}**`)
              lines.push(`- Resultado líquido do período: **${brl(answer.net)}**`)
            } else {
              lines.push('')
              lines.push(`Total${answer.category ? ` em ${answer.category}` : ''}: **${brl(answer.expense)}** (${answer.count} lançamento${answer.count === 1 ? '' : 's'}).`)
            }
            if (answer.items && answer.items.length > 0) {
              lines.push('')
              lines.push('Origem dos valores (até 5 registros):')
              for (const src of answer.items.slice(0, 5)) {
                const dt = src.date ? new Date(`${String(src.date).slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR') : '—'
                lines.push(`- ${dt} · ${src.description || 'Lançamento'}${src.status ? ` · ${src.status === 'pending' ? 'Pendente' : 'Realizado'}` : ''}: **${brl(src.amount)}**`)
              }
            }
          }
        } else if (localFallback) {
          lines = [`**${localFallback.title}**`, ...localFallback.lines]
          if (localFallback.sourceItems && localFallback.sourceItems.length > 0) {
            lines.push('')
            // Preserve each operand's provenance instead of concatenating a pooled
            // sample that can attribute an expense to an income query.
            const groups = new Map<string, typeof localFallback.sourceItems>()
            for (const src of localFallback.sourceItems) {
              const txRow = src.id ? tx.data?.find(row => row.id === src.id) : undefined
              const metric = src.metric || (txRow?.type === 'income' ? 'income' : txRow?.type === 'expense' || txRow?.type === 'sangria' ? 'expense' : undefined)
              const accountName = src.account || accounts.data?.find(a => a.id === txRow?.account_id && a.context === effectiveContext)?.name
              const group = src.scope || (metric === 'income' ? 'Receitas' : metric === 'expense' ? 'Despesas' : 'Registros')
              const existing = groups.get(group) || []
              existing.push({...src, account:accountName,metric})
              groups.set(group,existing)
            }
            for (const [label, items] of Array.from(groups.entries())) {
              lines.push('Origem dos valores · '+label+' (até 5 registros):')
              const unique = items.filter((src,i)=>!src.id||items.findIndex(other=>other.id===src.id)===i)
              const examples = [unique.find(src => src.status === 'done'), unique.find(src => src.status === 'pending')].filter((src): src is typeof unique[number] => Boolean(src))
              const sample = [...examples, ...unique.filter(src => !examples.includes(src))].slice(0, 5)
              for (const src of sample) {
                const dt = src.date ? new Date(`${String(src.date).slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR') : '—'
                lines.push(`- ${dt} · ${src.description || 'Lançamento'}${src.account ? ' · '+src.account : ''}${src.status ? ` · ${src.status === 'pending' ? 'Pendente' : 'Realizado'}` : ''}: **${brl(src.amount)}**`)
              }
            }
          }
        }
        if (!lines.length) lines = ['**Consulta ainda não identificada**', 'Não consegui identificar uma consulta financeira segura nessa pergunta. Posso consultar saldo registrado, receitas, despesas, faturas, categorias, valores a receber e projeções. Indique o período ou a conta se necessário. Nenhum valor foi presumido.']
        lines.push('')
        lines.push('_Resposta calculada localmente pelo Certim (sem envio ao Gemini)._')

        const assistantPayload = {
          id: crypto.randomUUID(),
          user_id: user.id,
          session_id: currentSessionId,
          context: effectiveContext,
          role: 'assistant' as const,
          content: lines.join('\n'),
          created_at: new Date(Math.max(Date.now(),Date.parse(userPayload.created_at)+1)).toISOString(),
          sync_status: 'pending',
          sync_attempts: 0,
        }
        await persistMessage(userPayload, assistantPayload)
        if (activeScope.current !== sendScope) return
        setInput('')
        setMessages([...history, assistantPayload] as Message[])
        success()
        return
      }

      await persistMessage(userPayload)
      if (activeScope.current !== sendScope) return
      setInput('')
      setMessages(history)
      await requestAssistant(history, currentSessionId)
    } catch (error: any) {
      errorHaptic()

      if (activeScope.current === sendScope) setSendNotice(error?.message || 'Não foi possível salvar a conversa. Confira sua pergunta e tente novamente.')
    } finally { sendFlight.current = false; setIsSending(false) }
  }

  const handleRetry = async () => {
    if (
      isSending ||
      !aiEnabled ||
      !sessionId ||
      messages.length === 0
    ) {
      return
    }

    await requestAssistant(
      messages,
      sessionId
    )
  }

  const handleClearChat = async () => {
    if (
      !sessionId ||
      !user?.id ||
      messages.length === 0
    ) {
      setShowClearSheet(false)
      return
    }

    try {
      vibrate([10])

      const ids =
        messages.map(
          (message) => message.id
        )

      const now = new Date().toISOString()

      await db.transaction(
        'rw',
        db.table('chat_history'),
        db.syncQueue,
        async () => {
          for (const id of ids) {
            const existing = await db.table('chat_history').get(id)
            await db
              .table('chat_history')
              .delete(id)

            await addToSyncQueue(
              user.id,
              'chat_history',
              'delete',
              id,
              {
                ...(existing || {}),
                id,
                user_id: existing?.user_id || user.id,
                deleted_at: now,
              }
            )
          }
        }
      )

      setMessages([])
      setFailedRequest(false)
      setRequestError(null)
      setShowClearSheet(false)

      success()

      showToast(
        'Histórico limpo.',
        'success'
      )
    } catch (error: any) {
      errorHaptic()

      showToast(
        error?.message ||
          'Erro ao limpar histórico.',
        'error'
      )
    }
  }

  const processingCopy = {
    preparing: {
      title: 'Preparando o contexto financeiro',
      description: 'Organizando os dados locais e os sinais calculados pelo DFL Finance.',
    },
    connecting: {
      title: 'Conectando ao Gemini',
      description: 'Abrindo uma conexão segura com o provedor de IA.',
    },
    generating: {
      title: 'Analisando sua pergunta',
      description: 'O Gemini está interpretando os números e prioridades do contexto atual.',
    },
    streaming: {
      title: 'Montando a resposta',
      description: 'A análise já começou a chegar e está sendo exibida em tempo real.',
    },
    finalizing: {
      title: 'Finalizando',
      description: 'Validando o término da resposta antes de salvar no histórico.',
    },
    idle: {
      title: 'Preparando o assistente',
      description: 'Iniciando a análise.',
    },
  } as const

  const formatTime = (
    date: string
  ) => {
    const parsed =
      new Date(date)

    if (
      Number.isNaN(
        parsed.getTime()
      )
    ) {
      return ''
    }

    return format(
      parsed,
      'HH:mm',
      {
        locale: ptBR,
      }
    )
  }

  if (loading) {
    return (
      <div className="mx-auto min-h-screen max-w-md bg-[#F7F6F2] p-5 dark:bg-[#0E151B]">
        <div className="h-32 animate-pulse rounded-[28px] bg-white dark:bg-slate-900" />
      </div>
    )
  }

  return (
    <div className="mx-auto flex min-h-[100dvh] w-full max-w-md flex-col bg-[#F7F6F2] font-sans dark:bg-[#0E151B]">
      <PageHeader
        variant="internal"
        title="Certim"
        subtitle="Assistente financeiro no contexto atual"
        rightSlot={
          <button
            type="button"
            onClick={() => {
              vibrate([4])
              setShowClearSheet(true)
            }}
            disabled={messages.length === 0}
            aria-label="Limpar conversa"
            className="flex h-10 w-10 items-center justify-center rounded-[14px] border border-black/5 bg-white text-slate-400 active:scale-95 disabled:opacity-30 dark:border-white/10 dark:bg-[#131C24]"
          >
            <Trash2 size={17} />
          </button>
        }
      />

      <div className="flex-1 px-4 pb-3 pt-3">
        <div className="mb-3 space-y-2.5">
          <ContextToggle />

          <div className="flex items-start gap-2 rounded-[16px] border border-emerald-500/15 bg-emerald-500/[0.06] px-3 py-2.5 dark:border-[#50C9A0]/20 dark:bg-[#50C9A0]/[0.08]">
            <Info
              size={14}
              className="mt-0.5 shrink-0 text-[#0F766E] dark:text-[#50C9A0]"
            />
            <p className="text-[11px] leading-4 text-slate-600 dark:text-slate-300">
              {aiEnabled ? 'Certim calcula consultas locais e usa Gemini para perguntas abertas.' : 'Certim consulta seus dados financeiros neste dispositivo, sem enviar informações ao Gemini.'}
            </p>
          </div>
        </div>

      <div className="space-y-3">
        {messages.length === 0 &&
        !isSending ? (
          <section className="rounded-[28px] border border-gray-200/70 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-[22px] bg-teal-50 dark:bg-teal-500/10">
              <Bot
                size={29}
                className="text-teal-600 dark:text-teal-400"
              />
            </div>

            <div className="mt-4 text-center">
              <h2 className="text-[17px] font-bold text-gray-900 dark:text-white">
                O que quer entender?
              </h2>

              <p className="mx-auto mt-1 max-w-[280px] text-[12px] leading-5 text-gray-400">
                O aplicativo já analisou tendências, caixa, categorias, recebíveis e qualidade da amostra.
              </p>
            </div>

            <div className="mt-5 space-y-2">
              {suggestedQuestions.map(
                (suggestion) => (
                  <button
                    type="button"
                    key={suggestion}
                    onClick={() => {
                      vibrate([4])
                      setInput(suggestion)
                    }}
                    className="flex w-full items-center justify-between rounded-[18px] bg-gray-50 px-4 py-3 text-left active:scale-[0.99] dark:bg-slate-800/70"
                  >
                    <span className="text-[12px] font-medium text-gray-700 dark:text-gray-300">
                      {suggestion}
                    </span>

                    <MessageSquare
                      size={15}
                      className="shrink-0 text-teal-500"
                    />
                  </button>
                )
              )}
            </div>
          </section>
        ) : (
          <div className="space-y-3">
            {messages.map(
              (message) => (
                <div
                  key={message.id}
                  data-message-role={message.role}
                  className={`flex ${
                    message.role === 'user'
                      ? 'justify-end'
                      : 'justify-start'
                  }`}
                >
                  <div
                    className={`min-w-0 max-w-[88%] break-words [overflow-wrap:anywhere] rounded-[24px] border px-4 py-3 shadow-sm ${
                      message.role === 'user'
                        ? 'border-teal-600 bg-teal-600 text-white'
                        : 'border-gray-200/70 bg-white dark:border-slate-800 dark:bg-slate-900'
                    }`}
                  >
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <div
                        className={`flex h-6 w-6 items-center justify-center rounded-full ${
                          message.role === 'user'
                            ? 'bg-white/15'
                            : 'bg-teal-50 dark:bg-teal-500/10'
                        }`}
                      >
                        {message.role === 'assistant' ? (
                          <Bot
                            size={13}
                            className="text-teal-600 dark:text-teal-400"
                          />
                        ) : (
                          <User
                            size={13}
                            className="text-white"
                          />
                        )}
                      </div>

                      <span
                        className={`text-[10px] font-semibold ${
                          message.role === 'user'
                            ? 'text-teal-50'
                            : 'text-gray-400'
                        }`}
                      >
                        {message.role === 'assistant'
                          ? (String(message.content || '').includes('calculada localmente pelo Certim')
                              ? 'Certim · Local'
                              : 'Assistente · Gemini')
                          : 'Você'}
                      </span>

                      <span
                        className={`text-[9px] ${
                          message.role === 'user'
                            ? 'text-teal-100'
                            : 'text-gray-400'
                        }`}
                      >
                        {formatTime(
                          message.created_at
                        )}
                      </span>
                      <span className="text-[10px] font-medium opacity-80" title={message.id}>
                        {message.sync_status === 'synced' ? 'Confirmado no servidor' : message.sync_status === 'failed' ? 'Salvo · confirmação falhou' : 'Salvo neste aparelho'}
                      </span>
                    </div>

                    {message.role === 'assistant' ? (
                      <AssistantMessageContent
                        content={message.content}
                      />
                    ) : (
                      <p className="whitespace-pre-wrap text-[14px] leading-6 text-white">
                        {message.content}
                      </p>
                    )}
                  </div>
                </div>
              )
            )}

            {isSending && (
              <div className="flex justify-start">
                <div className="max-w-[88%] rounded-[24px] border border-gray-200/70 bg-white px-4 py-3 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <div className="flex h-6 w-6 items-center justify-center rounded-full bg-teal-50 dark:bg-teal-500/10">
                      <Bot
                        size={13}
                        className="text-teal-600"
                      />
                    </div>

                    <span className="text-[10px] font-semibold text-gray-400">
                      {aiEnabled ? 'Assistente · Gemini' : 'Certim · Local'}
                    </span>
                  </div>

                  {streamingContent ? (
                    <>
                      <AssistantMessageContent
                        content={streamingContent}
                      />

                      <div className="mt-3 flex items-center gap-2 border-t border-gray-100 pt-3 dark:border-slate-800">
                        <Loader2
                          size={13}
                          className="animate-spin text-teal-600"
                        />
                        <span className="text-[10px] font-medium text-gray-400">
                          {processingCopy[processingStage].title}
                        </span>
                      </div>
                    </>
                  ) : (
                    <div>
                      <div className="flex items-start gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[14px] bg-teal-50 dark:bg-teal-500/10">
                          <Loader2
                            size={16}
                            className="animate-spin text-teal-600 dark:text-teal-400"
                          />
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className="text-[12px] font-semibold text-gray-700 dark:text-gray-200">
                            {processingCopy[processingStage].title}
                          </p>

                          <p className="mt-1 text-[10px] leading-4 text-gray-400 dark:text-gray-500">
                            {processingCopy[processingStage].description}
                          </p>
                        </div>
                      </div>

                      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-slate-800">
                        <div className="h-full w-1/3 animate-pulse rounded-full bg-teal-500" />
                      </div>

                      <div className="mt-3 flex items-center gap-2 text-[9px] text-gray-400">
                        <CheckCircle2
                          size={12}
                          className="text-teal-500"
                        />
                        <span>
                          Etapa atual — o tempo varia conforme a resposta e a conexão.
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {failedRequest &&
              !isSending && (
              <div className="flex justify-start">
                <div className="max-w-[92%] rounded-[22px] border border-red-200 bg-red-50 p-4 dark:border-red-900/40 dark:bg-red-950/20">
                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[14px] bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-300">
                      <AlertTriangle size={16} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] font-bold text-red-700 dark:text-red-300">
                        {requestError?.title || 'Não consegui concluir'}
                      </p>
                      <p className="mt-1 text-[11px] leading-5 text-red-600/90 dark:text-red-300/80">
                        {requestError?.message || 'Ocorreu um erro nesta tentativa.'}
                      </p>
                    </div>
                  </div>

                  {requestError?.partialText && (
                    <div className="mt-3 rounded-[16px] border border-red-200/70 bg-white/70 p-3 dark:border-red-900/30 dark:bg-slate-900/70">
                      <p className="mb-2 text-[9px] font-bold uppercase tracking-[0.08em] text-red-500">
                        Trecho recebido antes da interrupção
                      </p>
                      <AssistantMessageContent content={requestError.partialText} />
                    </div>
                  )}

                  <div className="mt-3 flex items-center gap-2">
                    {requestError?.retryable !== false && (
                      <button
                        type="button"
                        onClick={handleRetry}
                        className="flex items-center gap-2 rounded-[15px] bg-white px-3 py-2 text-[11px] font-bold text-red-600 shadow-sm active:scale-95 dark:bg-slate-900"
                      >
                        <RefreshCw size={14} />
                        Tentar novamente
                      </button>
                    )}

                    {requestError?.code === 'auth' && (
                      <button
                        type="button"
                        onClick={() => router.push('/login')}
                        className="rounded-[15px] bg-red-600 px-3 py-2 text-[11px] font-bold text-white active:scale-95"
                      >
                        Entrar novamente
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div
              ref={messagesEndRef}
            />
          </div>
        )}
      </div>

      <div className="sticky bottom-0 z-40 mx-auto w-full max-w-md bg-[#F7F6F2] px-4 pt-2 pb-[calc(12px+var(--safe-area-bottom))] dark:bg-[#0E151B]">
        {sendNotice && <p role="status" className="mb-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200">{sendNotice}</p>}
        <div className="mb-2 flex items-center justify-between rounded-[14px] border border-gray-200/70 bg-white/95 px-3 py-2 text-[10px] font-medium text-gray-600 shadow-sm backdrop-blur-xl dark:border-slate-800 dark:bg-slate-900/95 dark:text-gray-300">
          <span className="flex min-w-0 items-center gap-2">
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                isSending
                  ? 'animate-pulse bg-teal-500'
                  : 'bg-emerald-500'
              }`}
            />
            <span className="break-words">
              {aiEnabled ? 'Certim local + Gemini disponível' : 'Certim · consultas locais'}
            </span>
          </span>

          <span
            className={`ml-3 shrink-0 font-semibold ${
              isSending
                ? 'text-teal-600 dark:text-teal-400'
                : 'text-gray-500 dark:text-gray-400'
            }`}
          >
            {isSending ? 'Analisando…' : ''}
          </span>
        </div>

        <div className="flex items-center gap-2 rounded-[24px] border border-gray-200/70 bg-white p-2 shadow-lg dark:border-slate-800 dark:bg-slate-900">
          <input
            ref={inputRef}
            value={input}
            onChange={(event) =>
              setInput(
                event.target.value
              )
            }
            onKeyDown={(event) => {
              if (
                event.key === 'Enter' &&
                !event.shiftKey
              ) {
                event.preventDefault()
                handleSend()
              }
            }}
            disabled={
              isSending
            }
            placeholder={
              aiEnabled
                ? 'Pergunte sobre suas finanças...'
                : 'Pergunte ao Certim local (saldo, faturas, categorias)...'
            }
            className="min-w-0 flex-1 rounded-[17px] bg-gray-50 px-4 py-3 text-[14px] text-gray-900 outline-none placeholder:text-gray-400 dark:bg-slate-800 dark:text-white"
          />

          <button
            type="button"
            onClick={handleSend}
            aria-label="Enviar pergunta"
            disabled={
              !input.trim() ||
              isSending
            }
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[17px] bg-teal-600 text-white shadow-lg shadow-teal-600/20 active:scale-95 disabled:opacity-40"
          >
            {isSending ? (
              <Loader2
                size={18}
                className="animate-spin"
              />
            ) : (
              <Send size={18} />
            )}
          </button>
        </div>
      </div>

      {showClearSheet && (
        <div
          className="fixed inset-0 z-[120] flex items-end justify-center bg-black/45 backdrop-blur-sm"
          onClick={() =>
            setShowClearSheet(false)
          }
        >
          <div
            className="w-full max-w-md rounded-t-[32px] bg-white p-5 shadow-2xl dark:bg-slate-900"
            onClick={(event) =>
              event.stopPropagation()
            }
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h3 className="text-[18px] font-bold text-gray-900 dark:text-white">
                  Limpar conversa?
                </h3>

                <p className="mt-1 text-[12px] leading-5 text-gray-500">
                  As mensagens deste contexto serão removidas e sincronizadas como exclusões.
                </p>
              </div>

              <button
                type="button"
                onClick={() =>
                  setShowClearSheet(false)
                }
                className="flex h-9 w-9 items-center justify-center rounded-full bg-gray-100 dark:bg-slate-800"
              >
                <X size={17} />
              </button>
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() =>
                  setShowClearSheet(false)
                }
                className="flex-1 rounded-[18px] bg-gray-100 py-3 text-[13px] font-semibold dark:bg-slate-800"
              >
                Cancelar
              </button>

              <button
                type="button"
                onClick={handleClearChat}
                className="flex-1 rounded-[18px] bg-red-600 py-3 text-[13px] font-semibold text-white"
              >
                Limpar
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  )
}

export default function AssistantChatPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto min-h-screen max-w-md bg-[#F7F6F2] p-5 dark:bg-[#0E151B]">
          <div className="h-32 animate-pulse rounded-[28px] bg-white dark:bg-slate-900" />
        </div>
      }
    >
      <AssistantChatContent />
    </Suspense>
  )
}
