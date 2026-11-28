'use client'

import { useState } from 'react'
import { Download, Loader2 } from 'lucide-react'
import { createClient } from '@/lib/pocketbase/client'
import { useMonth } from '@/lib/context/MonthContext'
import MonthPicker from '@/components/ui/MonthPicker'
import { fixedItemsForMonth } from '@/lib/utils/monthLock'
import { buildMonthCsv, monthExportFilename } from '@/lib/utils/exportMonth'

// Lecture seule : contrairement à useMonthData, l'export ne crée ni ne clôture aucun mois.
async function loadMonth(monthKey: string) {
  const pb = createClient()
  const userId = pb.authStore.record?.id
  if (!userId) throw new Error('Session expirée, reconnecte-toi.')

  const members = await pb.collection('workspace_members').getFullList({ filter: pb.filter('user_id={:p0}', { p0: userId }) })
  const workspaceId = members[0]?.workspace_id
  if (!workspaceId) throw new Error('Espace introuvable.')

  const months = await pb.collection('months').getFullList({
    filter: pb.filter('workspace_id={:p0} && month_key={:p1}', { p0: workspaceId, p1: monthKey }),
  })
  const month = months[0] ?? null
  if (!month) return null

  const [envelopes, transactions, planned, liveFixed, fixedItemStatuses] = await Promise.all([
    pb.collection('envelopes').getFullList({ filter: pb.filter('month_id={:p0}', { p0: month.id }), sort: 'position', requestKey: null }),
    pb.collection('transactions').getFullList({ filter: pb.filter('month_id={:p0}', { p0: month.id }), sort: 'date', expand: 'category_id', requestKey: null }),
    pb.collection('planned_expenses').getFullList({ filter: pb.filter('month_id={:p0}', { p0: month.id }), sort: 'position', expand: 'category_id', requestKey: null }),
    pb.collection('fixed_items').getFullList({ filter: pb.filter('workspace_id={:p0} && is_active=true', { p0: workspaceId }), requestKey: null }),
    pb.collection('fixed_item_status').getFullList({ filter: pb.filter('workspace_id={:p0} && month_key={:p1}', { p0: workspaceId, p1: monthKey }), requestKey: null }),
  ])
  const withCat = (r: any) => ({ ...r, categories: r.expand?.category_id ?? null })

  return {
    monthKey,
    envelopes,
    transactions: transactions.map(withCat),
    planned: planned.map(withCat),
    fixedItems: fixedItemsForMonth(month, liveFixed as any[], monthKey),
    fixedItemStatuses,
  }
}

// iPhone (app installée) : feuille de partage → « Enregistrer dans Fichiers », Mail…
// Ailleurs, ou si le partage est refusé : téléchargement classique.
async function deliver(csv: string, filename: string) {
  const file = new File([csv], filename, { type: 'text/csv;charset=utf-8' })
  if (typeof navigator !== 'undefined' && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename })
      return
    } catch (err: any) {
      if (err?.name === 'AbortError') return // partage annulé par l'utilisateur
    }
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export default function ExportMonthCard() {
  const { monthKey, monthLabel } = useMonth()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ kind: 'error' | 'info'; text: string } | null>(null)

  async function run() {
    setBusy(true)
    setMessage(null)
    try {
      const data = await loadMonth(monthKey)
      if (!data) { setMessage({ kind: 'info', text: `Aucune donnée pour ${monthLabel}.` }); return }
      await deliver(buildMonthCsv(data), monthExportFilename(monthKey))
    } catch (err: any) {
      console.error('Export mensuel :', err)
      setMessage({ kind: 'error', text: err?.message && !err?.status ? err.message : "L'export a échoué, réessaie." })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="bg-[var(--bg-surface)] rounded-[20px] p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[15px] font-semibold text-[var(--text-primary)]">Mois à exporter</p>
        <MonthPicker />
      </div>
      <p className="text-[13px] text-[var(--text-secondary)]">
        Revenus, charges fixes, dépenses, courses, épargne et prévisionnel, avec une synthèse. Fichier CSV lisible dans Excel ou Numbers.
      </p>
      <button onClick={run} disabled={busy}
        className="w-full h-12 rounded-[16px] bg-accent text-accent-ink text-[15px] font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-60">
        {busy ? <Loader2 size={17} className="animate-spin" /> : <Download size={17} />}
        Exporter {monthLabel}
      </button>
      {message && (
        <p role={message.kind === 'error' ? 'alert' : 'status'}
          className={`text-[13px] ${message.kind === 'error' ? 'text-negative' : 'text-[var(--text-secondary)]'}`}>
          {message.text}
        </p>
      )}
    </div>
  )
}
