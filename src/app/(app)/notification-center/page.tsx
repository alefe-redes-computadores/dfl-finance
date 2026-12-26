'use client'
import { useRouter } from 'next/navigation'
import PageHeader from '@/components/PageHeader'
import NotificationPreferencesCard from '@/components/NotificationPreferencesCard'
export default function NotificationCenterSettingsPage() {
  const router = useRouter()
  return <main className="mx-auto max-w-2xl space-y-3.5 px-4 pb-32 text-slate-900 dark:text-slate-100">
    <PageHeader
      variant="internal"
      title="Preferências de notificações"
      subtitle="Alertas e horários do aplicativo"
      onBack={() => router.push('/notifications')}
      certimHref="/search"
      className="-mx-4"
    />
    <NotificationPreferencesCard />
  </main>
}
