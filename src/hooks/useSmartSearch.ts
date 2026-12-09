'use client'

import { useState, useEffect, useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/lib/db'
import { useAuth } from '@/lib/hooks/useAuth'
import { collectSmartSearchSuggestions, normalizeSmartLookup } from '@/lib/smartSearchTurbo'
export type { SmartSearchSuggestion } from '@/lib/smartSearchTurbo'

/**
 * A projeção local é observada por usuário/contexto, não por tecla.
 * Dexie invalida a leitura quando as transações observadas mudam.
 * O debounce limita somente a classificação das sugestões.
 */
export function useSmartSearch(
  query: string,
  context: 'dfl' | 'personal',
  type?: 'income' | 'expense'
) {
  const { user } = useAuth()
  const userId = user?.id
  const term = normalizeSmartLookup(query)
  const active = term.length >= 2
  const [debounced, setDebounced] = useState(term)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(term), 220)
    return () => clearTimeout(t)
  }, [term])

  const snapshot = useLiveQuery(async () => {
    if (!userId || !active) return undefined
    const rows = await db.transactions
      .where('[user_id+context]')
      .equals([userId, context])
      .toArray()
    return { userId, context, rows }
  }, [userId, context, active])

  return useMemo(() => {
    // useLiveQuery pode manter a última resposta enquanto troca dependências.
    // Nunca publicar sugestões de outro escopo ou de uma consulta anterior.
    if (!userId || !active || term !== debounced ||
        !snapshot || snapshot.userId !== userId || snapshot.context !== context) return []
    return collectSmartSearchSuggestions(snapshot.rows, debounced, type)
  }, [userId, context, active, term, debounced, snapshot, type])
}
