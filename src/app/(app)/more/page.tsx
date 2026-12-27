// src/app/(app)/more/page.tsx
'use client'
import { FinanceActionDock } from '@/components/FinanceActionDock'

import { useState, useEffect, useRef } from 'react'
import {
  getNativeNotificationPermission,
  requestNativeNotificationPermission,
  sendNativeNotificationTest,
  type NativeNotificationPermissionState,
} from '@/lib/nativeNotifications'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useAuth } from '@/lib/hooks/useAuth'
import { supabase } from '@/lib/supabase'
import {
  ChevronRight, Camera, Check, LogOut, Sun, Moon, X, Lock,
  Download, ReceiptText, PieChart, Settings, Bell, BellOff, Building, RefreshCw, Pencil
} from 'lucide-react'
import { useTheme } from '@/contexts/ThemeContext'
import { useToast } from '@/contexts/ToastContext'
import { getDynamicIcon } from '@/lib/iconUtils'
import { useContext_ } from '@/components/ContextToggle'
import Skeleton from '@/components/Skeleton'
import { useUserSettings } from '@/hooks/useUserSettings'
import { useIsAdmin } from '@/hooks/useAdmin'
import { availableMoreShortcuts, normalizeMoreShortcuts, type MoreShortcutId } from '@/lib/moreShortcuts'
import { useEligibleMeiShortcut } from '@/hooks/useEligibleMeiShortcut'
import { businessContextAllowed } from '@/lib/businessContextPolicy'

// 🔥 SERVIÇOS DE EXPORTAÇÃO
import { exportTransactionsToCSV, exportAnalysisToCSV, downloadCSV } from '@/lib/services/exportService'

// 🔥 SECTION TITLE
function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h4 className="text-[12px] font-semibold text-gray-400 dark:text-gray-500 mb-2 ml-1">
      {children}
    </h4>
  )
}

// 🔥 MENU ITEM
function MenuItem({
  iconName, label, href, disabled = false, onClick, badge,
  colorClass = 'text-teal-600 dark:text-teal-400 bg-teal-50 dark:bg-teal-900/30'
}: {
  iconName: string; label: string; href?: string; disabled?: boolean;
  onClick?: () => void; badge?: string; colorClass?: string;
}) {
  const router = useRouter()
  const IconComp = getDynamicIcon(iconName)

  const handleClick = () => {
    if (disabled) return
    if (href) router.push(href)
    else if (onClick) onClick()
  }

  const content = (
    <div className={`group w-full flex items-center gap-3 rounded-[16px] px-3 py-2.5 transition-all active:scale-[0.98] ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:bg-gray-50 dark:hover:bg-slate-700/50'}`}>
      <div className={`w-10 h-10 rounded-[14px] flex items-center justify-center shrink-0 ${disabled ? 'bg-gray-100 dark:bg-slate-700 text-gray-400' : colorClass}`}>
        <IconComp size={18} strokeWidth={2.2} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-semibold text-gray-800 dark:text-gray-200 truncate">{label}</p>
        {disabled && <p className="text-[12px] text-gray-400 dark:text-gray-500 mt-0.5 truncate">Requer contexto PJ ativo</p>}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {badge && <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-400">{badge}</span>}
        {disabled ? <Lock size={15} className="text-gray-300 dark:text-gray-600" /> : <ChevronRight size={16} className="text-gray-300 dark:text-gray-500 transition-transform group-hover:translate-x-0.5" />}
      </div>
    </div>
  )

  if (disabled) return <button type="button" className="w-full text-left" onClick={() => {}}>{content}</button>
  if (href) return <Link href={href} className="block w-full">{content}</Link>
  return <button type="button" className="w-full text-left" onClick={handleClick}>{content}</button>
}

// 🔥 MODAL DE PERFIL
function ProfileEditModal({ isOpen, onClose, name, setName, isGoogleLogin, onSave, saving }: any) {
  if (!isOpen) return null
  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
      <div className="app-overlay absolute" onClick={onClose} />
      <div className="app-modal-panel max-w-sm p-6 animate-in fade-in zoom-in-95">
        <div className="flex items-center justify-between mb-6">
          <h3 className="font-bold text-xl text-gray-800 dark:text-gray-100">Editar Perfil</h3>
          <button onClick={onClose} className="p-2 text-gray-400 hover:bg-gray-100 dark:hover:bg-slate-800 rounded-full transition-colors"><X size={20} /></button>
        </div>
        <div className="space-y-4 mb-6">
           <div>
             <label className="text-[12px] font-semibold text-gray-500 dark:text-gray-400 ml-1 mb-1 block">Nome de exibição</label>
             <input
               value={name}
               onChange={(e) => setName(e.target.value)}
               disabled={isGoogleLogin}
               className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-900 dark:text-gray-100 rounded-[16px] px-4 py-3 outline-none focus:ring-2 focus:ring-teal-500/20 transition-all disabled:opacity-60"
               placeholder="Seu nome"
             />
             {isGoogleLogin && (
               <p className="text-[11px] text-amber-500 mt-1.5 flex items-center gap-1">
                 <Lock size={10} /> Conta Google: alteração bloqueada.
               </p>
             )}
           </div>
        </div>
        <button
          onClick={onSave}
          disabled={saving || (isGoogleLogin && !name)}
          className="w-full flex items-center justify-center gap-2 py-3.5 bg-teal-600 hover:bg-teal-700 text-white rounded-[16px] font-bold shadow-lg shadow-teal-600/20 transition-all active:scale-[0.98] disabled:opacity-50"
        >
          {saving ? <RefreshCw size={18} className="animate-spin" /> : <Check size={18} />}
          Salvar Alterações
        </button>
      </div>
    </div>,
    document.body
  )
}

// 🔥 MODAL DE CONFIGURAÇÕES RÁPIDAS (COM PORTAL) - ✅ CORRIGIDO
function QuickSettingsModal({
  isOpen,
  onClose,
  notificationsEnabled,
  toggleNotifications,
  notificationPermissionLabel,
  nativeNotificationPermission,
  testNativeNotification,
  testingNotification,
}: any) {
  // ✅ CONSUME O TEMA DIRETAMENTE DO CONTEXTO
  const { theme, toggleTheme } = useTheme()
  
  if (!isOpen) return null

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center p-0 sm:p-6" onClick={onClose}>
      <div className="app-overlay absolute" />
      <div className="app-sheet-panel relative p-6 sm:mb-auto sm:max-w-sm sm:rounded-[28px] animate-in slide-in-from-bottom-10 duration-300" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-8">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-[20px] bg-gray-100 dark:bg-slate-700 flex items-center justify-center">
              <Settings size={24} className="text-gray-700 dark:text-gray-300" />
            </div>
            <h3 className="font-bold text-xl text-gray-800 dark:text-gray-100">Configurações</h3>
          </div>
          <button onClick={onClose} className="text-gray-400 dark:text-gray-500 p-2 hover:bg-gray-100 dark:hover:bg-slate-700 rounded-full transition-colors"><X size={20} /></button>
        </div>
        <div className="space-y-3">
          {/* Tema Escuro */}
          <div className="flex items-center justify-between bg-gray-50 dark:bg-slate-700/50 rounded-[20px] p-4 border border-gray-100 dark:border-slate-700 active:scale-[0.98] transition-transform">
            <div className="flex items-center gap-4">
              <div className="w-10 h-10 rounded-xl bg-white dark:bg-slate-800 flex items-center justify-center shadow-sm">
                {theme === 'dark' ? <Moon size={20} className="text-indigo-500" /> : <Sun size={20} className="text-amber-500" />}
              </div>
              <div>
                <p className="font-bold text-[14px] text-gray-800 dark:text-gray-200">Tema Escuro</p>
                <p className="text-[11px] text-gray-500 dark:text-gray-400 font-medium">{theme === 'dark' ? 'Ativado' : 'Desativado'}</p>
              </div>
            </div>
            <button 
              onClick={() => {
                toggleTheme()
              }} 
              className={`w-12 h-7 rounded-full relative transition-colors shadow-inner ${theme === 'dark' ? 'bg-teal-500' : 'bg-gray-300 dark:bg-gray-600'}`}
            >
              <div className={`absolute top-1 w-5 h-5 bg-white rounded-full transition-transform shadow-sm ${theme === 'dark' ? 'right-1' : 'left-1'}`} />
            </button>
          </div>

          {/* Notificações */}
          <div className="bg-[#F7F6F2] dark:bg-[#0E151B]/65 rounded-[20px] p-4 border border-black/[0.05] dark:border-white/[0.07]">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 shrink-0 rounded-xl bg-white dark:bg-[#131C24] flex items-center justify-center shadow-sm">
                {notificationsEnabled ? <Bell size={20} className="text-rose-500" /> : <BellOff size={20} className="text-gray-400" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-[14px] text-gray-800 dark:text-[#F3F5F7]">Notificações</p>
                <p className="text-[11px] text-gray-500 dark:text-[#9DB4CA] font-medium leading-4">{notificationsEnabled ? notificationPermissionLabel : 'Desativadas no DFL Finance'}</p>
              </div>
              <button type="button" aria-label={notificationsEnabled ? 'Desativar notificações' : 'Ativar notificações'} onClick={toggleNotifications} className={`w-12 h-7 shrink-0 rounded-full relative transition-colors shadow-inner ${notificationsEnabled ? 'bg-teal-500' : 'bg-gray-300 dark:bg-white/15'}`}>
                <div className={`absolute top-1 w-5 h-5 bg-white rounded-full transition-all shadow-sm ${notificationsEnabled ? 'right-1' : 'left-1'}`} />
              </button>
            </div>
            <button type="button" onClick={testNativeNotification} disabled={testingNotification || nativeNotificationPermission === 'denied'} className="mt-3 w-full rounded-[14px] border border-black/[0.06] bg-white px-4 py-2.5 text-[12px] font-semibold text-gray-700 transition-all active:scale-[0.98] disabled:opacity-50 dark:border-white/[0.08] dark:bg-[#131C24] dark:text-[#F3F5F7]">
              {testingNotification ? 'Testando…' : 'Enviar notificação de teste'}
            </button>
          </div>

        </div>
      </div>
    </div>,
    document.body
  )
}

// 🔥 MODAL DE EXPORTAÇÃO
function ExportModal({ isOpen, onClose, exporting, exportRange, setExportRange, exportContext, setExportContext, appMode, handleExport }: any) {
  if (!isOpen) return null
  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center p-0 sm:p-6 bg-black/50 backdrop-blur-sm" onClick={() => !exporting && onClose()}>
      <div className="bg-white dark:bg-[#131C24] p-6 rounded-t-[32px] sm:rounded-3xl w-full max-w-sm border border-black/[0.06] dark:border-white/[0.08] shadow-2xl animate-in slide-in-from-bottom-10 duration-300" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-between items-center mb-6">
          <h3 className="font-semibold text-xl text-gray-800 dark:text-[#F3F5F7]">Exportar Dados</h3>
          <button type="button" onClick={onClose} className="p-2 text-gray-400 hover:bg-black/5 dark:hover:bg-white/[0.06] rounded-full"><X size={20} /></button>
        </div>
        {appMode === 'full' && (
          <>
            <p className="text-[11px] font-semibold text-gray-400 dark:text-[#9DB4CA] uppercase mb-2 tracking-widest ml-1">Contexto</p>
            <div className="flex gap-2 mb-6">
              {(['dfl', 'personal'] as const).map((c) => (
                <button key={c} type="button" onClick={() => setExportContext(c)} className={`flex-1 py-3 rounded-2xl text-[13px] font-semibold transition-all active:scale-95 ${exportContext === c ? 'bg-teal-600 text-white shadow-md' : 'bg-[#F7F6F2] dark:bg-[#0E151B]/65 text-gray-600 dark:text-[#9DB4CA] border border-transparent'}`}>
                  {c === 'dfl' ? 'Empresa (PJ)' : 'Pessoal (PF)'}
                </button>
              ))}
            </div>
          </>
        )}
        <p className="text-[11px] font-semibold text-gray-400 dark:text-[#9DB4CA] uppercase mb-2 tracking-widest ml-1">Período</p>
        <div className="flex gap-2 mb-6">
          {[{ key: '7', label: '7d' }, { key: '14', label: '14d' }, { key: '30', label: '30d' }, { key: 'total', label: 'Tudo' }].map((opt) => (
            <button key={opt.key} type="button" onClick={() => setExportRange(opt.key)} className={`flex-1 py-3 rounded-2xl text-[13px] font-semibold transition-all active:scale-95 ${exportRange === opt.key ? 'bg-teal-600 text-white shadow-md' : 'bg-[#F7F6F2] dark:bg-[#0E151B]/65 text-gray-600 dark:text-[#9DB4CA] border border-transparent'}`}>
              {opt.label}
            </button>
          ))}
        </div>
        <div className="space-y-3">
          <button type="button" disabled={exporting} onClick={() => handleExport('transactions')} className="w-full flex items-center gap-4 p-4 rounded-[20px] bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-100 dark:border-emerald-900/30 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors active:scale-[0.98] disabled:opacity-50">
            <div className="w-10 h-10 rounded-xl bg-white dark:bg-slate-800 flex items-center justify-center shadow-sm">
              {exporting ? <RefreshCw size={20} className="text-emerald-600 animate-spin" /> : <ReceiptText size={20} className="text-emerald-600 dark:text-emerald-400" />}
            </div>
            <div className="text-left flex-1">
              <p className="font-bold text-[14px] text-gray-800 dark:text-gray-200">Extrato (Transações)</p>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 font-medium">Lista completa em CSV</p>
            </div>
          </button>
          <button type="button" disabled={exporting} onClick={() => handleExport('analysis')} className="w-full flex items-center gap-4 p-4 rounded-[20px] bg-indigo-50 dark:bg-indigo-900/20 border border-indigo-100 dark:border-indigo-900/30 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 transition-colors active:scale-[0.98] disabled:opacity-50">
            <div className="w-10 h-10 rounded-xl bg-white dark:bg-slate-800 flex items-center justify-center shadow-sm">
              {exporting ? <RefreshCw size={20} className="text-indigo-600 animate-spin" /> : <PieChart size={20} className="text-indigo-600 dark:text-indigo-400" />}
            </div>
            <div className="text-left flex-1">
              <p className="font-bold text-[14px] text-gray-800 dark:text-gray-200">Análise Consolidada</p>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 font-medium">Resumo por categorias</p>
            </div>
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}

export default function MorePage() {
  const router = useRouter()
  const { user } = useAuth()
  const { showToast } = useToast()
  const { appMode, setAppMode, effectiveContext } = useContext_()
  const { settings: userSettings, updateSettings } = useUserSettings()
  const { isAdmin, loading: adminLoading } = useIsAdmin()
  const businessShortcuts = effectiveContext === 'dfl' && businessContextAllowed(user?.id, appMode, effectiveContext, userSettings)
  const meiShortcut = useEligibleMeiShortcut(user?.id, businessShortcuts, userSettings?.preferences.commercial_tax_profiles)
  const availableShortcuts = availableMoreShortcuts(businessShortcuts, meiShortcut)
  const shortcutIds = normalizeMoreShortcuts(userSettings?.preferences.more_shortcuts)
  const [shortcutEditor, setShortcutEditor] = useState(false)
  const [shortcutSaving, setShortcutSaving] = useState(false)
  const shortcutBusy = useRef(false)
  useEffect(() => { setShortcutEditor(false) }, [user?.id, effectiveContext])
  async function toggleShortcut(id: MoreShortcutId) {
    if (shortcutBusy.current || !userSettings || userSettings.user_id !== user?.id || !availableShortcuts.some(item => item.id === id)) return
    const next = shortcutIds.includes(id) ? shortcutIds.filter(item => item !== id) : [...shortcutIds, id]
    if (next.length > 8) { showToast('Você pode fixar até 8 atalhos.', 'warning'); return }
    shortcutBusy.current = true; setShortcutSaving(true)
    try {
      const result = await updateSettings({ preferences: { more_shortcuts: next } })
      showToast(result.synced ? 'Atalhos atualizados' : 'Atalhos salvos neste aparelho · sincronização pendente', result.synced ? 'success' : 'info')
    } catch { showToast('Não foi possível salvar os atalhos.', 'error') }
    finally { shortcutBusy.current = false; setShortcutSaving(false) }
  }

  const [isClient, setIsClient] = useState(false)
  const [showExportModal, setShowExportModal] = useState(false)
  const [showSettingsModal, setShowSettingsModal] = useState(false)
  const [showProfileModal, setShowProfileModal] = useState(false)
  
  const [exportRange, setExportRange] = useState('30')
  const [exportContext, setExportContext] = useState<'dfl' | 'personal'>('personal')
  const [name, setName] = useState('')
  const [savingProfile, setSavingProfile] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [avatarError, setAvatarError] = useState(false)
  const [profileLoading, setProfileLoading] = useState(true)
  const [loadingPulse, setLoadingPulse] = useState(false)

  const [showCropModal, setShowCropModal] = useState(false)
  const [selectedImage, setSelectedImage] = useState<string | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const [exporting, setExporting] = useState(false)
  const [isSigningOut, setIsSigningOut] = useState(false)
  const signingOutRef = useRef(false)

  // Continuidade visual local: preserva expansões e posição, nunca dados financeiros.
  const moreRootRef = useRef<HTMLDivElement>(null)
  const [moreGroups, setMoreGroups] = useState({
    accounts: true, planning: false, intelligence: false, system: false,
  })
  const [groupsRestored, setGroupsRestored] = useState(false)
  const moreStateKey = 'dfl.finance.more.navigation.v1:' + (user?.id || 'guest')

  useEffect(() => {
    setGroupsRestored(false)
    try {
      const raw = window.sessionStorage.getItem(moreStateKey)
      const stored = raw ? JSON.parse(raw) : null
      if (stored && typeof stored === 'object') {
        setMoreGroups({
          accounts: stored.accounts === true,
          planning: stored.planning === true,
          intelligence: stored.intelligence === true,
          system: stored.system === true,
        })
      }
    } catch { /* A navegação continua sem storage. */ }
    setGroupsRestored(true)
  }, [moreStateKey])

  useEffect(() => {
    if (!groupsRestored) return
    try { window.sessionStorage.setItem(moreStateKey, JSON.stringify(moreGroups)) }
    catch { /* Preferências de navegação são opcionais. */ }
  }, [groupsRestored, moreGroups, moreStateKey])

  useEffect(() => {
    if (!user?.id || !groupsRestored) return
    const scroller = moreRootRef.current?.closest('.app-page') as HTMLElement | null
    if (!scroller) return
    const key = moreStateKey + ':scroll'
    let previousPosition = 0
    try {
      const remembered = Number(window.sessionStorage.getItem(key) || 0)
      if (Number.isFinite(remembered)) previousPosition = Math.max(0, remembered)
    } catch { /* Navegação sem estado anterior. */ }
    // Espera as seções controladas abrirem antes de restaurar a posição.
    const frame = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => { scroller.scrollTop = previousPosition })
    })
    const save = () => {
      try { window.sessionStorage.setItem(key, String(scroller.scrollTop)) }
      catch { /* Sem falha funcional. */ }
    }
    scroller.addEventListener('scroll', save, { passive: true })
    return () => {
      window.cancelAnimationFrame(frame)
      save()
      scroller.removeEventListener('scroll', save)
    }
  }, [moreStateKey, user?.id, groupsRestored])

  const toggleMoreGroup = (key: keyof typeof moreGroups) => {
    setMoreGroups(current => ({ ...current, [key]: !current[key] }))
  }

  const handleSafeSignOut = async () => {
    if (signingOutRef.current) return
    signingOutRef.current = true
    setIsSigningOut(true)
    try {
      // Nunca apaga IndexedDB ou a fila offline; isolamento é por usuário.
      const { error } = await supabase.auth.signOut()
      if (error) {
        showToast('Não foi possível encerrar a sessão. Confira a conexão e tente novamente.', 'error')
        return
      }
      router.replace('/login')
    } catch {
      showToast('Não foi possível confirmar a saída. Sua fila local foi preservada.', 'error')
    } finally {
      signingOutRef.current = false
      setIsSigningOut(false)
    }
  }

  useEffect(() => setIsClient(true), [])

  useEffect(() => {
    setExportContext(effectiveContext)
  }, [effectiveContext])

  const notificationsEnabled =
    userSettings?.preferences.push_notifications ?? false

  const [nativeNotificationPermission, setNativeNotificationPermission] =
    useState<NativeNotificationPermissionState>('unsupported')
  const [testingNotification, setTestingNotification] = useState(false)

  const refreshNativeNotificationPermission = async () => {
    try {
      const permission = await getNativeNotificationPermission()
      setNativeNotificationPermission(permission)
      return permission
    } catch {
      setNativeNotificationPermission('unsupported')
      return 'unsupported' as const
    }
  }

  useEffect(() => {
    if (!isClient) return
    void refreshNativeNotificationPermission()
  }, [isClient])

  const notificationPermissionLabel =
    nativeNotificationPermission === 'granted'
      ? 'Permitidas pelo Android'
      : nativeNotificationPermission === 'denied'
        ? 'Bloqueadas pelo Android'
        : nativeNotificationPermission === 'prompt' ||
            nativeNotificationPermission === 'prompt-with-rationale'
          ? 'Aguardando permissão do Android'
          : 'Disponíveis apenas no aplicativo'

  useEffect(() => {
    if (user?.id) {
      setName(user.user_metadata?.full_name || '')
      setLoadingPulse(true)
      const timer = setTimeout(() => {
        setProfileLoading(false)
        setLoadingPulse(false)
      }, 400)
      return () => clearTimeout(timer)
    }
  }, [user?.id, user?.user_metadata?.full_name])

  // ✅ Removido toggleTheme daqui – agora está dentro do modal

  const toggleNotifications = async () => {
    if (!user?.id) return
    const newValue = !notificationsEnabled

    try {
      if (newValue) {
        const permission = await requestNativeNotificationPermission()
        setNativeNotificationPermission(permission)

        if (permission === 'denied') {
          showToast(
            'O Android bloqueou as notificações. Libere a permissão nas configurações do aplicativo.',
            'info'
          )
          return
        }

        if (
          permission !== 'granted'
        ) {
          showToast(
            'A permissão de notificações ainda não foi concedida.',
            'info'
          )
          return
        }
      }

      const result = await updateSettings({
        preferences: { push_notifications: newValue },
      })

      showToast(
        result.synced
          ? newValue
            ? 'Notificações ativadas.'
            : 'Notificações desativadas.'
          : 'Preferência salva neste dispositivo e aguardando sincronização.',
        result.synced ? 'success' : 'info'
      )
    } catch (error: any) {
      showToast(
        error?.message || 'Não foi possível atualizar as notificações.',
        'error'
      )
    }
  }

  const testNativeNotification = async () => {
    if (testingNotification) return
    setTestingNotification(true)

    try {
      const result = await sendNativeNotificationTest()
      setNativeNotificationPermission(result.permission)

      if (!result.supported) {
        showToast(
          'O teste nativo está disponível somente no aplicativo Android.',
          'info'
        )
        return
      }

      if (result.permission === 'denied') {
        showToast(
          'Notificações bloqueadas pelo Android. Libere a permissão nas configurações do aplicativo.',
          'info'
        )
        return
      }

      if (!result.sent) {
        showToast(
          'Conceda a permissão do Android para enviar a notificação de teste.',
          'info'
        )
        return
      }

      showToast(
        'Notificação de teste agendada para alguns segundos.',
        'success'
      )
    } catch (error: any) {
      showToast(
        error?.message || 'Não foi possível testar a notificação.',
        'error'
      )
    } finally {
      setTestingNotification(false)
      void refreshNativeNotificationPermission()
    }
  }

  const toggleAppMode = () => {
    if (!user?.id) return

    const newMode = appMode === 'full' ? 'personal_only' : 'full'
    setAppMode(newMode)

    showToast(
      newMode === 'full'
        ? 'Modo PF e PJ ativado.'
        : 'Modo apenas PF ativado.',
      'success'
    )
  }

  const isGoogleLogin = user?.app_metadata?.provider === 'google'

  const saveName = async () => {
    if (!name.trim() || isGoogleLogin) return
    setSavingProfile(true)
    try {
      const { error } = await supabase.auth.updateUser({ data: { full_name: name } })
      if (error) throw error
      showToast('Perfil atualizado com sucesso!', 'success')
      setShowProfileModal(false)
      window.location.reload()
    } catch (err) {
      showToast('Erro ao atualizar perfil.', 'error')
    } finally {
      setSavingProfile(false)
    }
  }

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      showToast('Use uma imagem JPG, PNG ou WebP.', 'warning')
      return
    }

    if (file.size > 15 * 1024 * 1024) {
      showToast('A imagem deve ter no máximo 15 MB.', 'warning')
      return
    }

    const reader = new FileReader()
    reader.onload = (e) => {
      setSelectedImage(e.target?.result as string)
      setShowCropModal(true)
    }
    reader.onerror = () => showToast('Não foi possível ler a imagem.', 'error')
    reader.readAsDataURL(file)
  }

  const handleCropAndUpload = async () => {
    if (!canvasRef.current) return
    setUploading(true)
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    const img = document.createElement('img')
    img.onload = () => {
      const size = Math.min(img.width, img.height)
      canvas.width = 400
      canvas.height = 400
      ctx?.drawImage(img, (img.width - size) / 2, (img.height - size) / 2, size, size, 0, 0, 400, 400)
      canvas.toBlob(async (blob) => {
        if (!blob) return
        if (!user?.id) {
          showToast('Sessão expirada. Entre novamente.', 'error')
          setUploading(false)
          return
        }

        const file = new File([blob], 'avatar.jpg', { type: 'image/jpeg' })
        const filePath = `${user.id}/avatar.jpg`
        const { error: uploadError } = await supabase.storage
          .from('avatars')
          .upload(filePath, file, { cacheControl: '3600', upsert: true })
        if (uploadError) {
          showToast('Erro no upload da foto', 'error')
          setUploading(false)
          return
        }
        const { data } = supabase.storage.from('avatars').getPublicUrl(filePath)
        const avatarUrl = `${data.publicUrl}?v=${Date.now()}`
        const { error: profileError } = await supabase.auth.updateUser({
          data: { custom_avatar_url: avatarUrl },
        })
        if (profileError) {
          showToast('Foto enviada, mas não foi possível atualizar o perfil.', 'error')
          setUploading(false)
          return
        }
        showToast('Foto atualizada com sucesso!', 'success')
        setUploading(false)
        setShowCropModal(false)
        window.location.reload()
      }, 'image/jpeg')
    }
    img.src = selectedImage!
  }

  const handleExport = async (type: 'transactions' | 'analysis') => {
    if (!user?.id) return
    setExporting(true)
    try {
      const finalContext = appMode === 'personal_only' ? 'personal' : exportContext
      let csvData = '', fileNameData = ''
      if (type === 'transactions') {
        const { csv, filename } = await exportTransactionsToCSV(user.id, finalContext, exportRange)
        csvData = csv; fileNameData = filename
      } else {
        const { csv, filename } = await exportAnalysisToCSV(user.id, finalContext, new Date())
        csvData = csv; fileNameData = filename
      }
      downloadCSV(csvData, fileNameData)
      showToast('Exportação concluída com sucesso!', 'success')
      setShowExportModal(false)
    } catch (error: any) {
      showToast(error.message || 'Erro ao exportar dados.', 'error')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div ref={moreRootRef} className="w-full max-w-md mx-auto min-h-0 bg-[#F7F6F2] dark:bg-[#0E151B] pb-4 font-sans transition-colors duration-300">
      {loadingPulse && (
        <div className="fixed top-12 right-6 z-50">
          <div className="w-2.5 h-2.5 bg-teal-500 rounded-full animate-pulse shadow-[0_0_10px_rgba(20,184,166,0.8)]" />
        </div>
      )}

      {/* Crop Modal (COM PORTAL) */}
      {isClient && showCropModal && createPortal(
        <div className="fixed inset-0 z-[9999] bg-black/90 backdrop-blur-sm flex flex-col items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white dark:bg-slate-800 p-6 rounded-[32px] animate-in fade-in zoom-in-95 duration-200">
            <h3 className="font-bold text-xl mb-6 text-center text-gray-800 dark:text-gray-100">Ajuste a foto</h3>
            <div className="relative w-full aspect-square bg-gray-100 dark:bg-slate-700 overflow-hidden rounded-[24px] shadow-inner border border-gray-200 dark:border-slate-600">
              {selectedImage && <img src={selectedImage} alt="Crop" className="w-full h-full object-cover" />}
            </div>
            <div className="flex gap-4 mt-6">
              <button type="button" onClick={() => setShowCropModal(false)} className="flex-1 py-4 bg-gray-100 dark:bg-slate-700 text-gray-600 dark:text-gray-300 rounded-[20px] font-bold transition-colors hover:bg-gray-200 dark:hover:bg-slate-600 active:scale-95">Cancelar</button>
              <button type="button" onClick={handleCropAndUpload} disabled={uploading} className="flex-1 py-4 bg-teal-600 text-white rounded-[20px] font-bold shadow-lg shadow-teal-600/20 hover:bg-teal-700 transition-colors active:scale-95 flex items-center justify-center gap-2 disabled:opacity-50">
                {uploading ? <RefreshCw size={18} className="animate-spin" /> : <Check size={18} />} Salvar Foto
              </button>
            </div>
            <canvas ref={canvasRef} className="hidden" />
          </div>
        </div>, document.body
      )}

      {/* Renderizando Modais */}
      {isClient && (
        <>
          <ExportModal isOpen={showExportModal} onClose={() => setShowExportModal(false)} exporting={exporting} exportRange={exportRange} setExportRange={setExportRange} exportContext={exportContext} setExportContext={setExportContext} appMode={appMode} handleExport={handleExport} />
          <QuickSettingsModal 
            isOpen={showSettingsModal} 
            onClose={() => setShowSettingsModal(false)} 
            notificationsEnabled={notificationsEnabled}
            toggleNotifications={toggleNotifications}
            notificationPermissionLabel={notificationPermissionLabel}
            nativeNotificationPermission={nativeNotificationPermission}
            testNativeNotification={testNativeNotification}
            testingNotification={testingNotification}
          />
          <ProfileEditModal isOpen={showProfileModal} onClose={() => setShowProfileModal(false)} name={name} setName={setName} isGoogleLogin={isGoogleLogin} onSave={saveName} saving={savingProfile} />
        </>
      )}

      {/* PERFIL UNIFICADO E BANNER PRO */}
      <div className="px-4 pt-4 mb-5">
        {profileLoading ? (
          <div className="bg-white dark:bg-slate-800 p-4 rounded-[24px] flex items-center gap-4 shadow-sm border border-gray-200/70 dark:border-slate-700 animate-pulse">
            <Skeleton variant="circle" width="56px" height="56px" />
            <div className="flex-1 space-y-2">
              <Skeleton variant="text" width="120px" />
              <Skeleton variant="text" width="180px" />
            </div>
          </div>
        ) : (
          <div className="bg-white dark:bg-slate-800 p-4 rounded-[24px] flex items-center gap-4 shadow-sm border border-gray-200/70 dark:border-slate-700 animate-in fade-in duration-300">
            <div className="relative w-[56px] h-[56px] shrink-0 group">
              {avatarError ? (
                <div
                  aria-label="Perfil"
                  className="flex h-full w-full items-center justify-center rounded-[18px] border border-emerald-500/20 bg-emerald-500/10 text-[20px] font-semibold text-[#0F766E] dark:border-[#50C9A0]/25 dark:bg-[#50C9A0]/15 dark:text-[#50C9A0]"
                >
                  {(name || user?.email || 'U').trim().charAt(0).toUpperCase()}
                </div>
              ) : (
                <img
                  src={user?.user_metadata?.custom_avatar_url || user?.user_metadata?.avatar_url || '/avatar.png'}
                  onError={() => setAvatarError(true)}
                  className={`w-full h-full rounded-[18px] object-cover shadow-sm transition-all ${uploading ? 'opacity-50' : 'opacity-100 group-hover:scale-[1.02]'}`}
                  alt="Perfil"
                />
              )}
              <label className="absolute inset-0 flex items-center justify-center bg-black/40 rounded-[18px] cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity backdrop-blur-[2px]">
                <Camera size={18} className="text-white" />
                <input type="file" accept="image/*" className="hidden" onChange={handleFileSelect} disabled={uploading} />
              </label>
            </div>

            <div className="flex-1 min-w-0">
              <h2 className="font-semibold text-[15px] text-gray-800 dark:text-gray-100 truncate mb-0.5">{name || 'Usuário'}</h2>
              <p className="text-[12px] text-gray-400 dark:text-gray-500 truncate">{user?.email}</p>
            </div>

            <button
              type="button"
              onClick={() => setShowProfileModal(true)}
              className="w-10 h-10 rounded-[14px] border border-teal-200/50 dark:border-teal-900/30 bg-teal-50 dark:bg-teal-900/20 flex items-center justify-center text-teal-600 dark:text-teal-400 hover:bg-teal-100 dark:hover:bg-teal-900/40 transition-colors active:scale-[0.98] shrink-0"
            >
              <Pencil size={18} />
            </button>
          </div>
        )}

        {/* CONTEXTOS DO APP */}
        <div className="mt-3 rounded-[24px] border border-gray-200/70 bg-white px-4 py-4 shadow-sm dark:border-slate-700 dark:bg-slate-800">
          <div className="mb-3 flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] bg-blue-50 dark:bg-blue-900/30">
              <Building size={17} className="text-blue-600 dark:text-blue-400" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-[14px] font-semibold text-gray-800 dark:text-gray-100">
                Contextos do app
              </h3>
              <p className="text-[11px] text-gray-400 dark:text-gray-500">
                {appMode === 'full'
                  ? 'Pessoal e Empresa estão disponíveis'
                  : 'Somente o contexto Pessoal está ativo'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1 rounded-[16px] border border-gray-200/70 bg-gray-100 p-1 dark:border-slate-700 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => appMode !== 'personal_only' && toggleAppMode()}
              className={`min-h-10 rounded-[12px] px-3 text-[12px] font-semibold transition-all active:scale-[0.98] ${
                appMode === 'personal_only'
                  ? 'bg-white text-gray-900 shadow-sm dark:bg-slate-700 dark:text-white'
                  : 'text-gray-500 dark:text-gray-400'
              }`}
            >
              Só pessoal
            </button>

            <button
              type="button"
              onClick={() => appMode !== 'full' && toggleAppMode()}
              className={`min-h-10 rounded-[12px] px-3 text-[12px] font-semibold transition-all active:scale-[0.98] ${
                appMode === 'full'
                  ? 'bg-white text-gray-900 shadow-sm dark:bg-slate-700 dark:text-white'
                  : 'text-gray-500 dark:text-gray-400'
              }`}
            >
              Pessoal + Empresa
            </button>
          </div>
        </div>
      </div>

      {/* R409: acesso rapido sem percorrer todos os menus */}
      <div className="px-4"><FinanceActionDock /></div>
      <nav aria-label="Atalhos frequentes" className="px-4 pb-3">
        <div className="grid grid-cols-2 gap-2">
          {shortcutIds.flatMap(id => availableShortcuts.filter(item => item.id === id)).map((item) => {
            const ShortcutIcon = getDynamicIcon(item.icon)
            return (
              <button
                key={item.href}
                type="button"
                onClick={() => router.push(item.href)}
                className="flex min-h-11 min-w-0 items-center gap-2 rounded-[15px] border border-gray-200/70 bg-white px-3 py-2.5 text-left text-[12px] font-semibold text-gray-700 shadow-sm transition-colors hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-500 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-800 dark:text-gray-200 dark:hover:bg-slate-700/60"
              >
                <ShortcutIcon size={16} className="shrink-0 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                <span className="min-w-0 truncate">{item.label}</span>
              </button>
            )
          })}
        </div>
        <button type="button" aria-expanded={shortcutEditor} disabled={!userSettings || shortcutSaving} onClick={() => setShortcutEditor(value => !value)} className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 text-xs font-semibold text-teal-700 disabled:opacity-50 dark:text-teal-300">
          <Pencil size={14}/> {shortcutEditor ? 'Concluir' : 'Personalizar atalhos'}
        </button>
        {shortcutEditor && <div role="group" aria-label="Escolher atalhos" className="space-y-1 rounded-[20px] border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-800">
          {availableShortcuts.map(item => {
            const Icon = getDynamicIcon(item.icon)
            const selected = shortcutIds.includes(item.id)
            return <button key={item.id} type="button" aria-pressed={selected} disabled={shortcutSaving} onClick={() => void toggleShortcut(item.id)} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-xs font-semibold disabled:opacity-50">
              <Icon size={18} className="shrink-0 text-teal-600 dark:text-teal-400"/><span className="min-w-0 flex-1 break-words">{item.label}</span>
              {selected ? <Check size={18} className="text-teal-500"/> : <span className="text-lg text-slate-400" aria-hidden="true">+</span>}
            </button>
          })}
        </div>}
      </nav>

      {/* BLOCOS REORGANIZADOS */}
      <div data-r463-menu="compact" className="px-4 space-y-3 animate-in fade-in slide-in-from-bottom-4 duration-500">
        <details open={moreGroups.accounts} className="group overflow-hidden rounded-[20px] border border-gray-200/70 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-800">
          <summary onClick={event => { event.preventDefault(); toggleMoreGroup('accounts') }} className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-500 [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 text-[13px] font-semibold text-gray-800 dark:text-gray-100">{businessShortcuts ? 'Contas e empresas' : 'Contas e organização pessoal'}</span>
            <ChevronRight size={16} className="shrink-0 text-gray-400 transition-transform group-open:rotate-90" aria-hidden="true" />
          </summary>
          <div className="px-2 pb-2">
          <div className="space-y-1">
            {businessShortcuts && (<MenuItem iconName="store" label="Gestão comercial" href="/commercial" badge="OFF" colorClass="text-teal-700 dark:text-teal-400 bg-teal-50 dark:bg-teal-900/30" />)}
            <MenuItem iconName="wallet" label="Contas" href="/accounts" colorClass="text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30" />
            <MenuItem iconName="credit-card" label="Cartões de Crédito" href="/cards" colorClass="text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-900/30" />
            <MenuItem iconName="tags" label="Categorias" href="/categories" colorClass="text-cyan-600 dark:text-cyan-400 bg-cyan-50 dark:bg-cyan-900/30" />
            <MenuItem iconName="hash" label="Tags" href="/tags" colorClass="text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-700" />
            <MenuItem iconName="users" label="Contatos" href="/contacts" colorClass="text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-900/30" />
          </div>
          </div>
        </details>

        <details open={moreGroups.planning} className="group overflow-hidden rounded-[20px] border border-gray-200/70 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-800">
          <summary onClick={event => { event.preventDefault(); toggleMoreGroup('planning') }} className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-500 [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 text-[13px] font-semibold text-gray-800 dark:text-gray-100">Planejamento e compromissos</span>
            <ChevronRight size={16} className="shrink-0 text-gray-400 transition-transform group-open:rotate-90" aria-hidden="true" />
          </summary>
          <div className="px-2 pb-2">
          <div className="space-y-1">
            <MenuItem iconName="activity" label="Radar de Fôlego" href="/cash-pressure" colorClass="text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-900/30" />
            <MenuItem iconName="piggy-bank" label="Meu plano financeiro" href="/planning" colorClass="text-violet-600 dark:text-violet-400 bg-violet-50 dark:bg-violet-900/30" />
            <MenuItem iconName="gauge" label="Ritmo Financeiro" href="/spending-pulse" colorClass="text-teal-600 dark:text-teal-400 bg-teal-50 dark:bg-teal-900/30" />
            <MenuItem iconName="pie-chart" label="Orçamento" href="/budgets" colorClass="text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30" />
            <MenuItem iconName="target" label="Metas e Caixinhas" href="/goals" colorClass="text-teal-600 dark:text-teal-400 bg-teal-50 dark:bg-teal-900/30" />
            <MenuItem iconName="trending-up" label="Projeções" href="/projections" colorClass="text-green-600 dark:text-green-400 bg-green-50 dark:bg-green-900/30" />
            <MenuItem iconName="repeat" label="Recorrências" href="/subscriptions" colorClass="text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/30" />
            <MenuItem iconName="calendar-days" label="Agenda financeira" href="/agenda" colorClass="text-indigo-700 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-900/30" />
            <MenuItem iconName="calendar-clock" label="Compromissos e caixa" href="/commitment-center" colorClass="text-teal-700 dark:text-teal-400 bg-teal-50 dark:bg-teal-900/30" />
            <MenuItem iconName="file-text" label="Financiamentos" href="/financings" colorClass="text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-900/30" />
            <MenuItem iconName="users" label="Quem me deve" href="/debts" colorClass="text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-900/30" />
            <MenuItem iconName="arrow-right-left" label={businessShortcuts ? "Empréstimos PF/PJ" : "Empréstimos"} href={appMode === 'full' ? '/loans' : undefined} disabled={appMode === 'personal_only'} colorClass="text-violet-600 dark:text-violet-400 bg-violet-50 dark:bg-violet-900/30" />
          </div>
          </div>
        </details>

        <details open={moreGroups.intelligence} className="group overflow-hidden rounded-[20px] border border-gray-200/70 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-800">
          <summary onClick={event => { event.preventDefault(); toggleMoreGroup('intelligence') }} className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-500 [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 text-[13px] font-semibold text-gray-800 dark:text-gray-100">Inteligência e relatórios</span>
            <ChevronRight size={16} className="shrink-0 text-gray-400 transition-transform group-open:rotate-90" aria-hidden="true" />
          </summary>
          <div className="px-2 pb-2">
          <div className="space-y-1">
            <MenuItem iconName="bot" label="Assistente financeiro" href="/assistant" badge="IA" colorClass="text-pink-600 dark:text-pink-400 bg-pink-50 dark:bg-pink-900/30" />
            <MenuItem iconName="search" label="Buscar e comandar" href="/search" colorClass="text-violet-600 dark:text-violet-400 bg-violet-50 dark:bg-violet-900/30" />
            <MenuItem iconName="brain-circuit" label="Central de Inteligência Financeira" href="/intelligence-center" colorClass="text-teal-700 dark:text-teal-400 bg-teal-50 dark:bg-teal-900/30" />
            <MenuItem iconName="sparkles" label="Observações do Finance" href="/intelligence-center/observations" colorClass="text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-900/20" />
            <MenuItem iconName="chart-no-axes-combined" label="Tendências Financeiras" href="/financial-trends" colorClass="text-indigo-700 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-900/30" />
            <MenuItem iconName="heart-pulse" label="Diagnóstico de Saúde Financeira" href="/financial-health" colorClass="text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30" />
            <MenuItem iconName="calendar-check" label="Revisão mensal · comparativos" href="/monthly-review" colorClass="text-teal-700 dark:text-teal-400 bg-teal-50 dark:bg-teal-900/30" />
            <MenuItem iconName="search-check" label="Revisar lançamentos e pendências" href="/review" colorClass="text-teal-700 dark:text-teal-400 bg-teal-50 dark:bg-teal-900/30" />
            <MenuItem iconName="check-square" label="Inbox financeira" href="/conciliation" colorClass="text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-900/30" />
            <MenuItem iconName="receipt" label="Central de Comprovantes" href="/receipts" colorClass="text-teal-600 dark:text-teal-400 bg-teal-50 dark:bg-teal-900/30" />
            <MenuItem iconName="file-spreadsheet" label="Importar Extrato (CSV)" href="/import-csv" colorClass="text-emerald-500 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30" />
            <MenuItem iconName="pie-chart" label="Relatórios Avançados" href="/reports" colorClass="text-fuchsia-600 dark:text-fuchsia-400 bg-fuchsia-50 dark:bg-fuchsia-900/30" />
            {/* 🔥 REMOVIDO: Relatório Personalizado (já existe no BottomNav e tem Relatórios Avançados) */}

            {!adminLoading && isAdmin && (
              <MenuItem
                iconName="shield"
                label="Painel do Administrador"
                href="/admin/sync"
                colorClass="text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-900/30"
              />
            )}
          </div>
          </div>
        </details>

        <details open={moreGroups.system} className="group overflow-hidden rounded-[20px] border border-gray-200/70 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-800">
          <summary onClick={event => { event.preventDefault(); toggleMoreGroup('system') }} className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-500 [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 text-[13px] font-semibold text-gray-800 dark:text-gray-100">Sistema, avisos e segurança</span>
            <ChevronRight size={16} className="shrink-0 text-gray-400 transition-transform group-open:rotate-90" aria-hidden="true" />
          </summary>
          <div className="px-2 pb-2">
          <div className="space-y-1">
            <MenuItem iconName="bell" label="Central de Notificações" href="/notifications" colorClass="text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-900/30" />
            <MenuItem iconName="bell-ring" label="Programar lembretes financeiros e fiscais" href="/notification-center" colorClass="text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-900/20" />
            <MenuItem iconName="sliders-horizontal" label="Central de Configurações" href="/settings" colorClass="text-teal-600 dark:text-teal-400 bg-teal-50 dark:bg-teal-500/10" />
            <MenuItem iconName="settings" label="Aparência e ajustes rápidos" onClick={() => setShowSettingsModal(true)} colorClass="text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-slate-700" />
            <MenuItem iconName="download" label="Exportar Dados" onClick={() => setShowExportModal(true)} colorClass="text-gray-600 dark:text-gray-400 bg-gray-100 dark:bg-gray-700" />
            <MenuItem iconName="smartphone" label="Atualizações do aplicativo" href="/updates" colorClass="text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-900/30" />
            <MenuItem iconName="shield-check" label="Diagnóstico e integridade" href="/data-safety" colorClass="text-teal-700 dark:text-teal-400 bg-teal-50 dark:bg-teal-900/30" />
          </div>
          </div>
        </details>
      </div>

      {/* LOGOUT */}
      <div className="px-4 mt-5 mb-3">
        <button type="button" onClick={handleSafeSignOut} disabled={isSigningOut} aria-busy={isSigningOut} className="w-full flex items-center justify-between rounded-[24px] border border-red-200/60 dark:border-red-900/40 bg-white dark:bg-slate-800 px-4 py-3.5 text-left shadow-sm hover:bg-red-50 dark:hover:bg-red-900/20 active:scale-[0.98] transition-all">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-[14px] bg-red-50 dark:bg-red-900/20 flex items-center justify-center shrink-0">
              <LogOut size={18} className="text-red-500 dark:text-red-400" strokeWidth={2.3} />
            </div>
            <div className="min-w-0">
              <p className="text-[14px] font-semibold text-red-500 dark:text-red-400">{isSigningOut ? 'Encerrando sessão…' : 'Sair do aplicativo'}</p>
              <p className="text-[12px] text-gray-400 dark:text-gray-500">Encerrar sessão neste dispositivo</p>
            </div>
          </div>
          <ChevronRight size={16} className="text-red-300 dark:text-red-500/70 shrink-0" />
        </button>
      </div>

      <div className="text-center pb-2 opacity-80 px-4">
        <p className="text-[11px] font-semibold text-gray-400 dark:text-gray-500">DFL Finance · Versão do Android em Atualizações</p>
        <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-1">Desenvolvido por <span className="font-semibold text-teal-600 dark:text-teal-400">Álefe Jôhsefe</span></p>
      </div>
    </div>
  )
}
