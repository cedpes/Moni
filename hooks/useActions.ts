'use client'

import { useCallback, useRef, useState } from 'react'
import { showToast } from '@/components/ui/Toast'

/**
 * Exécute les actions qui écrivent en base.
 * - Une même action (même clé) ne peut pas partir deux fois en parallèle (double tap),
 *   le verrou est posé tout de suite, sans attendre le rendu du bouton désactivé.
 * - Un échec est toujours affiché, jamais avalé.
 * `saving` suit l'action "save" (le bouton principal du formulaire).
 */
export function useActions() {
  const running = useRef(new Set<string>())
  const [saving, setSaving] = useState(false)

  const run = useCallback(async (key: string, action: () => unknown, cleanup?: () => void) => {
    if (running.current.has(key)) return
    running.current.add(key)
    if (key === 'save') setSaving(true)
    try {
      await action()
    } catch (err) {
      console.error(`Action "${key}" en échec :`, err)
      showToast("L'opération a échoué. Vérifie les montants affichés, puis réessaie.")
    } finally {
      running.current.delete(key)
      if (key === 'save') setSaving(false)
      cleanup?.()
    }
  }, [])

  return { saving, run }
}
