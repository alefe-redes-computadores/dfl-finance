'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Bell, BellOff, BellRing, CalendarClock, Check, ChevronDown,
  ChevronUp, Clock3, CreditCard, HandCoins, Landmark, Repeat2, Target,
  WalletCards, CircleDollarSign, ShieldCheck, ShieldAlert, TestTube2,
  RefreshCw, LockKeyhole, Sparkles,
} from 'lucide-react'
import { useAuth } from '@/lib/hooks/useAuth'
import { exampleNotificationContent, type NotificationPrivacy } from '@/lib/notificationPrivacy'
import { useUserSettings } from '@/hooks/useUserSettings'
import { useContext_ } from '@/components/ContextToggle'
import { useEligibleMeiShortcut } from '@/hooks/useEligibleMeiShortcut'
import { businessContextAllowed } from '@/lib/businessContextPolicy'
import { useToast } from '@/contexts/ToastContext'
import { useHapticFeedback } from '@/hooks/useHapticFeedback'
import {
  getNativeNotificationPermission,
  requestNativeNotificationPermission,
  sendNativeNotificationTest,
  type NativeNotificationPermissionState,
} from '@/lib/nativeNotifications'
import {
  NOTIFICATION_KINDS, normalizeNotificationRules, resolveNotificationRule,
  type NotificationKind, type NotificationRule,
} from '@/lib/nativeNotificationRules'

const kinds = [
  { id: 'invoices', title: 'Cartões e faturas', subtitle: 'Somente faturas com saldo em aberto', Icon: CreditCard },
  { id: 'transactions', title: 'Despesas e receitas previstas', subtitle: 'Lançamentos pendentes, sem somar ao saldo', Icon: CircleDollarSign },
  { id: 'debts', title: 'Quem me deve', subtitle: 'Recebíveis e atrasos não quitados', Icon: HandCoins },
  { id: 'financings', title: 'Financiamentos', subtitle: 'Parcelas e datas previstas', Icon: Landmark },
  { id: 'loans', title: 'Empréstimos', subtitle: 'Compromissos não liquidados', Icon: WalletCards },
  { id: 'subscriptions', title: 'Assinaturas', subtitle: 'Cobranças recorrentes ativas', Icon: Repeat2 },
  { id: 'goals', title: 'Metas financeiras', subtitle: 'Prazos de objetivos ainda em andamento', Icon: Target },
  { id: 'taxes', title: 'MEI · DAS mensal', subtitle: 'Competências MEI registradas e ainda sem confirmação manual', Icon: Landmark },
] as const

const leadOptions = [30, 15, 7, 5, 3, 2, 1, 0]
const repeatOptions = [
  { value: 0, title: 'Não repetir' },
  { value: 1, title: 'Todos os dias' },
  { value: 2, title: 'A cada 2 dias' },
  { value: 3, title: 'A cada 3 dias' },
  { value: 7, title: 'Semanalmente' },
]
const hours = Array.from({length:16}, (_,i)=>i+6)
const shell = 'rounded-[23px] border border-slate-200/75 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-800/90'
const pill = (selected: boolean) => `min-h-9 rounded-xl border px-3 py-2 text-[11px] font-semibold transition active:scale-[0.98] disabled:opacity-50 ${selected
  ? 'border-teal-500/70 bg-teal-600 text-white'
  : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'}`

export default function NotificationPreferencesCard() {
  const {user}=useAuth()
  return <NotificationPreferencesPanel key={user?.id||'anonymous'} />
}

function NotificationPreferencesPanel() {
  const mounted=useRef(false)
  const savingFlight=useRef(false)
  const permissionFlight=useRef(false)
  const testingFlight=useRef(false)
  const [requesting,setRequesting]=useState(false)
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[])
  const { settings, loading, unverified, updateSettings } = useUserSettings()
  const { user } = useAuth()
  const { appMode, effectiveContext } = useContext_()
  const fiscalAllowed = useEligibleMeiShortcut(user?.id, businessContextAllowed(user?.id, appMode, effectiveContext, settings), settings?.preferences.commercial_tax_profiles)
  const { showToast } = useToast()
  const { light, success, error: hapticError } = useHapticFeedback()
  const [permission, setPermission] = useState<NativeNotificationPermissionState | null>(null)
  const [expanded, setExpanded] = useState<NotificationKind | null>('invoices')
  const [reminderGroup, setReminderGroup] = useState<'financial' | 'fiscal'>('financial')
  const visibleGroup = fiscalAllowed ? reminderGroup : 'financial'
  useEffect(() => { if (!fiscalAllowed) { setReminderGroup('financial'); setExpanded(current => current === 'taxes' ? 'invoices' : current) } }, [fiscalAllowed])
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)

  const checkPermission = useCallback(() => {
    void getNativeNotificationPermission()
      .then(setPermission)
      .catch(() => setPermission('unsupported'))
  }, [])
  useEffect(() => {
    checkPermission()
    const onResume = () => { if (document.visibilityState === 'visible') checkPermission() }
    document.addEventListener('visibilitychange', onResume)
    return () => document.removeEventListener('visibilitychange', onResume)
  }, [checkPermission])

  const prefs = settings?.preferences
  const privacyModes: { value: NotificationPrivacy; title: string; hint: string }[] = [
    { value: 'private', title: 'Discreto', hint: 'Ocultar detalhes financeiros' },
    { value: 'contextual', title: 'Contextual', hint: 'Informar tipo e vencimento sem valores' },
    { value: 'full', title: 'Detalhado', hint: 'Exibir conteúdo financeiro autorizado' },
  ]
  const preview = exampleNotificationContent(prefs?.notification_privacy)
  const enabled = prefs?.push_notifications === true
  const onboarding = !!prefs && !prefs.notification_onboarding_done && !enabled
  const enabledCount = prefs ? NOTIFICATION_KINDS.filter(kind => (kind !== 'taxes' || fiscalAllowed) && prefs.notification_categories[kind] !== false).length : 0

  const save = async (patch: Record<string, unknown>, message?: string) => {
    if (!settings || !mounted.current || savingFlight.current) return
    savingFlight.current=true
    setSaving(true)
    light()
    try {
      const result = await updateSettings({ preferences: patch })
      if (!mounted.current) return
      if (!result.synced) showToast('Salvo neste aparelho; sincronização pendente.', 'info')
      else if (message) showToast(message, 'success')
      success()
    } catch {
      if(mounted.current){hapticError();showToast('Não foi possível salvar suas preferências.', 'error')}
    } finally {
      savingFlight.current=false
      if(mounted.current)setSaving(false)
    }
  }

  const toggleMaster = async () => {
    if (!prefs || savingFlight.current || permissionFlight.current) return
    permissionFlight.current=true
    setRequesting(true)
    try {
    if (!enabled) {
      try {
        const result = await requestNativeNotificationPermission()
        if(!mounted.current)return
        setPermission(result)
        if (result === 'denied') {
          hapticError()
          showToast('O Android bloqueou os avisos. Libere a permissão nas configurações do aparelho.', 'warning')
          return
        }
        if (result === 'unsupported') {
          showToast('Agendamento local disponível no APK Android. As preferências podem ser organizadas no PWA.', 'info')
          return
        }
        if (result !== 'granted') return
      } catch {
        showToast('Não consegui solicitar a permissão de notificações.', 'error')
        return
      }
    }
    await save({ push_notifications: !enabled, notification_onboarding_done: true }, enabled ? 'Alertas pausados.' : 'Alertas ativados.')
    } finally {permissionFlight.current=false;if(mounted.current)setRequesting(false)}
  }

  const updateCategory = async (kind: NotificationKind) => {
    if (!prefs) return
    await save({ notification_categories: {
      ...prefs.notification_categories,
      [kind]: prefs.notification_categories[kind] === false,
    } })
  }

  const updateRule = async (kind: NotificationKind, patch: Partial<NotificationRule>) => {
    if (!prefs) return
    const normalized = normalizeNotificationRules({
      ...prefs.notification_rules,
      [kind]: { ...prefs.notification_rules?.[kind], ...patch },
    })
    await save({ notification_rules: normalized })
  }

  const test = async () => {
    if (testingFlight.current || permissionFlight.current) return
    testingFlight.current=true
    setTesting(true)
    try {
      const result = await sendNativeNotificationTest(prefs)
      if(!mounted.current)return
      setPermission(result.permission)
      if (!result.supported) showToast('O teste real de notificação funciona no APK Android.', 'info')
      else if (result.sent) { success(); showToast('Teste agendado para alguns segundos.', 'success') }
      else showToast('Permissão não concedida. Verifique as configurações do Android.', 'warning')
    } catch {
      hapticError()
      showToast('Falha no agendamento de teste do Android.', 'error')
    } finally { testingFlight.current=false;if(mounted.current)setTesting(false) }
  }

  if(loading||!prefs)return <section aria-busy="true" aria-label="Carregando preferências de notificações" className={`${shell} p-4`}><div className="h-5 w-44 animate-pulse rounded bg-slate-100 dark:bg-slate-700"/><div className="mt-3 h-16 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-700"/></section>

  return (
    <div className="space-y-3.5 text-slate-900 dark:text-slate-100" aria-label="Preferências de notificações">
      <div className="flex items-center gap-3 px-1 pb-1"><div className="min-w-0 flex-1"><h2 className="text-[15px] font-bold">Meus alertas</h2><p className="text-[11px] text-slate-500 dark:text-slate-400">Você decide o que receber e quando.</p></div><BellRing className="text-teal-500" size={23}/></div>

      {unverified && <p role="status" className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-[12px] text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">Não consegui ler suas preferências salvas. Abaixo está o padrão deste aparelho.</p>}

      {onboarding && <section className="rounded-[25px] bg-slate-950 p-4 text-white dark:border dark:border-teal-500/20">
        <div className="flex items-center gap-2 text-teal-300"><Sparkles size={19}/><span className="text-xs font-bold">Bem-vindo aos alertas do Finance</span></div>
        <p className="mt-2 text-[15px] font-bold">Prazos no seu ritmo, sem spam.</p>
        <p className="mt-1 text-[11px] leading-5 text-slate-300">Primeiro personalize cartões, cobranças e metas. Depois ative quando quiser. A permissão do Android só será solicitada após seu toque.</p>
        <button type="button" disabled={saving} onClick={() => void save({ notification_onboarding_done: true })}
          className="mt-3 min-h-10 rounded-xl bg-white/10 px-3 text-xs font-bold text-teal-200">Entendi, configurar</button>
      </section>}

      <section className={`${shell} p-4`} aria-label="Controle geral dos avisos">
        <div className="flex items-start gap-3">
          <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${enabled ? 'bg-teal-500/10 text-teal-600 dark:text-teal-300' : 'bg-slate-100 text-slate-500 dark:bg-slate-700'}`}>
            {enabled ? <Bell size={20}/> : <BellOff size={20}/>}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-[14px] font-bold">Alertas financeiros</h2>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{enabled ? `${enabledCount} categorias disponíveis` : 'Desativados. Nenhum aviso financeiro será agendado.'}</p>
          </div>
          <button type="button" role="switch" aria-label="Ativar notificações financeiras" aria-checked={enabled}
            disabled={loading || !prefs || saving || requesting} onClick={() => void toggleMaster()}
            className={`relative h-7 w-12 shrink-0 rounded-full transition disabled:opacity-40 ${enabled ? 'bg-teal-600' : 'bg-slate-300 dark:bg-slate-600'}`}>
            <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow ${enabled ? 'left-6' : 'left-1'}`}/>
          </button>
        </div>
        <div className="mt-3 flex items-start gap-2 rounded-xl bg-slate-50 p-3 text-[11px] text-slate-600 dark:bg-slate-900/65 dark:text-slate-300">
          {permission === 'granted' ? <ShieldCheck size={16} className="shrink-0 text-teal-500"/>
            : <ShieldAlert size={16} className="shrink-0 text-amber-500"/>}
          <div className="min-w-0 flex-1">
            {permission === 'granted' ? 'Android autorizou os alertas.'
              : permission === 'denied' ? 'Permissão bloqueada. Abra as configurações do Android para permitir avisos.'
              : permission === 'unsupported' ? 'Visualização PWA: agendamentos locais exigem o APK Android.'
              : permission === 'prompt' || permission === 'prompt-with-rationale' ? 'A permissão será solicitada ao ativar os avisos.'
              : 'Verificando a permissão no aparelho…'}
          </div>
          <button type="button" aria-label="Rever permissão" onClick={checkPermission}><RefreshCw size={15}/></button>
        </div>
        <button type="button" disabled={testing || requesting} onClick={() => void test()}
          className="mt-2 flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 text-xs font-bold dark:border-slate-700">
          <TestTube2 size={16}/>{testing ? 'Testando…' : 'Enviar notificação de teste'}
        </button>
      </section>

      <section className={`${shell} p-4`}>
        <div className="flex items-center gap-2"><LockKeyhole size={17} className="text-teal-500"/><h2 className="text-[13px] font-bold">Privacidade e horário</h2></div>
        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Escolha quanto o Finance comunica nas notificações do dispositivo. A mudança vale para os próximos lembretes reconciliados; avisos já exibidos pelo Android não são reescritos.</p>
        <div role="group" aria-label="Privacidade do conteúdo" className="mt-3 space-y-1">
          {privacyModes.map(mode => <button key={mode.value} type="button"
            aria-pressed={prefs?.notification_privacy === mode.value}
            disabled={saving || !prefs} onClick={() => void save({ notification_privacy: mode.value })}
            className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2 py-2 text-left disabled:opacity-50">
            <span aria-hidden="true" className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${prefs?.notification_privacy === mode.value ? 'border-teal-500 bg-teal-600 text-white' : 'border-slate-400 dark:border-slate-500'}`}>
              {prefs?.notification_privacy === mode.value && <Check size={13}/>}
            </span>
            <span><span className="block text-sm font-semibold">{mode.title}</span><span className="block text-xs text-slate-500 dark:text-slate-400">{mode.hint}</span></span>
          </button>)}
        </div>
        <div className="mt-3 rounded-2xl bg-slate-50 p-3.5 dark:bg-slate-900/65">
          <p className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">Prévia do aviso · exemplo</p>
          <div className="mt-3 flex items-center gap-3">
            <CreditCard size={20} className="shrink-0 text-amber-500"/>
            <div className="min-w-0"><p className="text-sm font-semibold">{preview.title}</p><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{preview.body}</p></div>
          </div>
        </div>
        <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-700">
          <div className="flex items-center gap-2"><LockKeyhole size={16} className="text-slate-500"/><h3 className="text-sm font-semibold">Privacidade na tela bloqueada</h3></div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Preferência dos lembretes financeiros. O Android pode aplicar proteção adicional.</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button type="button" disabled={saving || !prefs} aria-pressed={prefs?.notification_lockscreen !== 'public'} className={pill(prefs?.notification_lockscreen !== 'public')} onClick={() => void save({ notification_lockscreen: 'private' })}>Ocultar conteúdo</button>
            <button type="button" disabled={saving || !prefs} aria-pressed={prefs?.notification_lockscreen === 'public'} className={pill(prefs?.notification_lockscreen === 'public')} onClick={() => void save({ notification_lockscreen: 'public' })}>Permitir conteúdo</button>
          </div>
        </div>
        <div className="mt-3 flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400"><Clock3 size={15}/> Horários permitidos: 06h–21h. Cada categoria pode ter seu horário.</div>
      </section>

      <details className={`${shell} p-4`}>
        <summary className="cursor-pointer text-sm font-bold">Padrões gerais e apresentação</summary>
        <p className="mt-2 text-xs leading-5 text-slate-500 dark:text-slate-400">Os padrões valem para categorias sem personalização. Suas regras específicas serão preservadas.</p>
        <div className="mt-3 space-y-3">
          <div><p className="mb-2 text-xs font-bold">Antecedência padrão</p><div className="flex flex-wrap gap-1.5">{leadOptions.map(days=><button key={days} type="button" disabled={saving||requesting} aria-pressed={prefs.notification_lead_days.includes(days)} className={pill(prefs.notification_lead_days.includes(days))} onClick={()=>{const next=prefs.notification_lead_days.includes(days)?prefs.notification_lead_days.filter(d=>d!==days):[...prefs.notification_lead_days,days].sort((a,b)=>b-a);if(next.length)void save({notification_lead_days:next});else showToast('Escolha pelo menos uma antecedência padrão.','warning')}}>{days===0?'No dia':days+'d antes'}</button>)}</div></div>
          <div><p className="mb-2 text-xs font-bold">Horário padrão</p><div className="flex flex-wrap gap-1.5">{hours.map(hour=><button key={hour} type="button" disabled={saving||requesting} aria-pressed={prefs.notification_hour===hour} className={pill(prefs.notification_hour===hour)} onClick={()=>void save({notification_hour:hour})}>{String(hour).padStart(2,'0')}:00</button>)}</div></div>
          {([{key:'notification_overdue' as const,title:'Continuar avisando vencidos',desc:'Controle geral; quando pausado, nenhuma categoria repete avisos vencidos.'},{key:'notification_grouping' as const,title:'Agrupar avisos do mesmo horário',desc:'Reúne os compromissos do mesmo contexto.'},{key:'notification_action_open' as const,title:'Botão Abrir nos avisos',desc:'Abre o registro correspondente sem movimentar dinheiro.'}]).map(({key,title,desc})=><button key={key} type="button" role="switch" aria-label={title} aria-checked={prefs[key]!==false} disabled={saving||requesting} onClick={()=>void save({[key]:prefs[key]===false})} className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl bg-slate-50 p-3 text-left dark:bg-slate-900"><span className="min-w-0"><span className="block text-xs font-bold">{title}</span><span className="block text-[11px] text-slate-500 dark:text-slate-400">{desc}</span></span><span aria-hidden="true" className={`relative h-6 w-11 shrink-0 rounded-full ${prefs[key]!==false?'bg-teal-600':'bg-slate-300 dark:bg-slate-600'}`}><span className={`absolute top-1 h-4 w-4 rounded-full bg-white ${prefs[key]!==false?'right-1':'left-1'}`}/></span></button>)}
        </div>
      </details>

      <div className="px-1 pt-1">
        <h2 className="text-[15px] font-bold">Escolha seus lembretes</h2>
        <p className="mt-1 text-[11px] leading-5 text-slate-500 dark:text-slate-400">Antecedências diferentes, repetição após o vencimento e valor mínimo por assunto. Toque na categoria para personalizar.</p>
      </div>

      <nav aria-label="Tipos de lembretes" className={`grid gap-2 ${fiscalAllowed ? "grid-cols-2" : "grid-cols-1"}`}>
        <button type="button" aria-pressed={reminderGroup === 'financial'}
          onClick={() => { light(); setReminderGroup('financial'); setExpanded('invoices') }}
          className={pill(reminderGroup === 'financial')}>Financeiros</button>
        {fiscalAllowed && <button type="button" aria-pressed={visibleGroup === 'fiscal'}
          onClick={() => { light(); setReminderGroup('fiscal'); setExpanded('taxes') }}
          className={pill(visibleGroup === 'fiscal')}>Fiscais · MEI</button>}
      </nav>
      {visibleGroup === 'fiscal' && <p className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-[11px] leading-5 text-slate-500 dark:text-slate-400">
        Só agenda avisos se você confirmar o enquadramento MEI e a competência inicial na Gestão Comercial. Não confere débitos na Receita.
      </p>}

      {kinds.filter(item => visibleGroup === 'fiscal' ? item.id === 'taxes' : item.id !== 'taxes').map(({ id, title, subtitle, Icon }) => {
        const active = prefs.notification_categories[id] !== false
        const open = expanded === id
        const rule = resolveNotificationRule(id, prefs || {})
        return <section key={id} className={`${shell} overflow-hidden`}>
          <div className="flex items-center gap-3 px-3.5 py-3">
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] ${active ? 'bg-teal-500/10 text-teal-600 dark:text-teal-300' : 'bg-slate-100 text-slate-400 dark:bg-slate-700'}`}><Icon size={19}/></span>
            <button type="button" aria-expanded={open} onClick={() => { light(); setExpanded(open ? null : id) }} className="min-w-0 flex-1 text-left">
              <span className="block text-[12px] font-bold">{title}</span>
              <span className="mt-0.5 block text-[10px] leading-4 text-slate-500 dark:text-slate-400">{subtitle}</span>
            </button>
            <button type="button" role="switch" aria-label={`Ativar ${title}`} aria-checked={active} disabled={!prefs || saving}
              onClick={() => void updateCategory(id)} className={`relative h-6 w-11 shrink-0 rounded-full disabled:opacity-50 ${active ? 'bg-teal-600' : 'bg-slate-300 dark:bg-slate-600'}`}>
              <span className={`absolute top-1 h-4 w-4 rounded-full bg-white transition-all ${active ? 'left-6' : 'left-1'}`}/>
            </button>
            <button type="button" aria-label={open ? 'Recolher categoria' : 'Expandir categoria'} onClick={() => setExpanded(open ? null : id)}>
              {open ? <ChevronUp size={17} className="text-slate-400"/> : <ChevronDown size={17} className="text-slate-400"/>}
            </button>
          </div>
          {open && <div className="space-y-3 border-t border-slate-200/70 px-3.5 py-3.5 dark:border-slate-700/70">
            <div>
              <p className="mb-2 flex items-center gap-2 text-[11px] font-bold"><CalendarClock size={15} className="text-teal-500"/> Avisar antes do vencimento</p>
              <div className="flex flex-wrap gap-1.5">{leadOptions.map(days => <button key={days} type="button" disabled={!prefs || saving}
                aria-pressed={rule.leadDays.includes(days)} className={pill(rule.leadDays.includes(days))}
                onClick={() => void updateRule(id, { leadDays: rule.leadDays.includes(days)
                  ? rule.leadDays.filter(x => x !== days) : [...rule.leadDays, days] })}>
                {days === 0 ? 'No dia' : `${days}d antes`}{rule.leadDays.includes(days) ? <Check size={12} className="ml-1 inline"/> : null}
              </button>)}</div>
            </div>
            <div>
              <p className="mb-2 text-[11px] font-bold">Se continuar vencido</p>
              <div className="flex flex-wrap gap-1.5">{repeatOptions.map(option => <button key={option.value} type="button" disabled={!prefs || saving}
                className={pill(rule.overdueEveryDays === option.value)} aria-pressed={rule.overdueEveryDays === option.value}
                onClick={() => void updateRule(id, { overdueEveryDays: option.value })}>{option.title}</button>)}</div>
              {rule.overdueEveryDays > 0 && <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                <span>Parar de repetir após:</span>{[7, 14, 30].map(days => <button type="button" key={days} disabled={!prefs || saving}
                aria-pressed={rule.overdueMaxDays === days} className={pill(rule.overdueMaxDays === days)} onClick={() => void updateRule(id, { overdueMaxDays: days })}>{days} dias</button>)}
              </div>}
              {prefs?.notification_overdue === false && <p className="mt-2 text-[10px] text-amber-600">Avisos vencidos estão pausados nos padrões gerais acima. Ative-os para usar esta regra.</p>}
            </div>
            <div>
              <p className="mb-2 flex items-center gap-2 text-[11px] font-bold"><Clock3 size={15} className="text-teal-500"/> Horário nesta categoria</p>
              <div className="flex gap-1.5 overflow-x-auto pb-1">{hours.map(hour => <button type="button" key={hour} disabled={!prefs || saving}
                aria-pressed={rule.hour === hour} className={`${pill(rule.hour === hour)} shrink-0`} onClick={() => void updateRule(id, { hour })}>
                {String(hour).padStart(2, '0')}:00</button>)}</div>
            </div>
            {id !== 'taxes' && <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-900/60">
              <label htmlFor={`notification-min-${id}`} className="block text-[11px] font-bold">Valor mínimo para avisar (R$)</label>
              <p className="mt-1 text-[10px] leading-4 text-slate-500 dark:text-slate-400">Zero significa sem limite adicional. Faturas quitadas nunca geram lembretes.</p>
              <input key={`${id}:${rule.minimumAmount}`} id={`notification-min-${id}`} type="number" min="0" max="1000000" step="0.01" inputMode="decimal"
                defaultValue={rule.minimumAmount} disabled={!prefs || saving} aria-label={`Valor mínimo para ${title}`}
                onBlur={event => {
                  const value = Number(event.currentTarget.value)
                  if (Number.isFinite(value) && value >= 0 && value !== rule.minimumAmount) void updateRule(id, { minimumAmount: value })
                }} className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-[13px] font-semibold outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-800"/>
            </div>}
          </div>}
        </section>
      })}

      <section className="flex gap-2 rounded-[20px] border border-teal-500/20 bg-teal-500/5 px-3.5 py-3 text-[11px] leading-5 text-slate-600 dark:text-slate-300">
        <ShieldCheck size={19} className="mt-0.5 shrink-0 text-teal-600"/>
        <p>Regras salvas na sua conta e também neste aparelho para uso offline. O Android pode atrasar alarmes para economizar bateria. Os lembretes não movimentam dinheiro nem quitam contas automaticamente.</p>
      </section>
    </div>
  )
}
