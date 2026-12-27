'use client'
import { useEffect, useState } from 'react'

const DOCK_ID = 'finance-inline-action-dock'
const DOCK_EVENT = 'dfl.finance.inline-action-dock'

/** The optional actions live in the route flow, not above transaction rows. */
export function FinanceActionDock() {
  useEffect(() => {
    window.dispatchEvent(new Event(DOCK_EVENT))
    return () => queueMicrotask(() => window.dispatchEvent(new Event(DOCK_EVENT)))
  }, [])
  return <div id={DOCK_ID} className="mb-2 flex flex-wrap items-center gap-2 empty:hidden" />
}

export function useFinanceActionDock(pathname: string) {
  const [target, setTarget] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (!['/home', '/transactions', '/analysis', '/more'].includes(pathname)) {
      setTarget(null)
      return
    }
    const update = () => setTarget(document.getElementById(DOCK_ID))
    update()
    window.addEventListener(DOCK_EVENT, update)
    return () => window.removeEventListener(DOCK_EVENT, update)
  }, [pathname])
  return target?.isConnected ? target : null
}
