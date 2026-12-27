'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { createClient } from '@/lib/pocketbase/client'
import { getMonthLabel, fixedItemMonthlyAmount } from '@/lib/utils'
import { fixedItemsForMonth, shouldAutoClose, toSnapshot } from '@/lib/utils/monthLock'

interface MonthData {
  month: any
  envelopes: any[]
  transactions: any[]
  planned: any[]
  fixedItems: any[]
  fixedItemStatuses: any[]
}

const EMPTY: MonthData = { month: null, envelopes: [], transactions: [], planned: [], fixedItems: [], fixedItemStatuses: [] }

const DEFAULT_ENVELOPES = [
  { slug: 'charges', name: 'Charges fixes', icon: '🏠', position: 0 },
  { slug: 'plaisir', name: 'Plaisir', icon: '✨', position: 1 },
  { slug: 'epargne', name: 'Épargne', icon: '💰', position: 2 },
  { slug: 'courses', name: 'Courses', icon: '🛒', position: 3 },
]

// Dernières données connues par mois (mémoire de l'onglet uniquement) : on les affiche
// tout de suite en changeant de page ou de mois, puis on les rafraîchit en arrière-plan.
const cache = new Map<string, MonthData>()

// Créations en cours ou faites : deux chargements simultanés ne doivent pas créer deux
// fois le même mois ou les mêmes enveloppes.
const creations = new Map<string, Promise<any>>()

function createOnce<T>(key: string, create: () => Promise<T>): Promise<T> {
  const pending = creations.get(key)
  if (pending) return pending
  const promise = create()
  creations.set(key, promise)
  promise.catch(() => creations.delete(key))
  return promise
}

export function clearMonthCache() {
  cache.clear()
  creations.clear()
}

// Ajoute un alias `.categories` (compatible avec l'ancien embed Supabase `*, categories(name, icon)`)
// à partir de la relation PocketBase `expand.category_id`.
function withCategoryAlias(record: any) {
  return { ...record, categories: record.expand?.category_id ?? null }
}

// Enregistre une valeur dérivée (recalculée à chaque chargement) sans bloquer l'affichage.
function saveDerived(collection: string, id: string, data: Record<string, unknown>) {
  createClient().collection(collection).update(id, data)
    .catch(err => console.error(`Synchronisation ${collection} en échec :`, err))
}

async function loadMonth(monthKey: string, workspaceId: string, isLatest: () => boolean): Promise<MonthData> {
  const pb = createClient()
  const key = `${workspaceId}:${monthKey}`
  const ofMonth = pb.filter('month_id.workspace_id={:p0} && month_id.month_key={:p1}', { p0: workspaceId, p1: monthKey })
  const ofWorkspaceMonth = pb.filter('workspace_id={:p0} && month_key={:p1}', { p0: workspaceId, p1: monthKey })

  // Tout en parallèle, sans attendre l'identifiant du mois : un seul aller-retour
  const [months, envs, txs, pln, allFixed, statuses] = await Promise.all([
    pb.collection('months').getFullList({ filter: ofWorkspaceMonth }),
    pb.collection('envelopes').getFullList({ filter: ofMonth, sort: 'position' }),
    pb.collection('transactions').getFullList({ filter: ofMonth, sort: '-date', expand: 'category_id' }),
    pb.collection('planned_expenses').getFullList({ filter: ofMonth, sort: 'position', expand: 'category_id' }),
    pb.collection('fixed_items').getFullList({ filter: pb.filter('workspace_id={:p0} && is_active=true', { p0: workspaceId }) }),
    pb.collection('fixed_item_status').getFullList({ filter: ofWorkspaceMonth }),
  ])

  let m: any = months[0] ?? await createOnce(`month:${key}`, () => pb.collection('months').create({
    workspace_id: workspaceId,
    month_key: monthKey,
    label: getMonthLabel(monthKey),
    income: 0,
    courses_budget: 0,
    courses_weekly_budget: 0,
  }))
  const inMonth = (r: any) => r.month_id === m.id

  // Items fixes du mois : copie figée si le mois est clôturé, sinon les versions valables ce mois-ci
  const fixed = fixedItemsForMonth(m, allFixed as any[], monthKey)

  // Auto-clôture d'un mois passé ouvert pour la première fois : on fige ses revenus/charges
  if (shouldAutoClose(m, monthKey)) {
    m = await pb.collection('months').update(m.id, {
      is_closed: true, closed_at: new Date().toISOString(), fixed_snapshot: toSnapshot(fixed),
    })
  }

  // Calculer le total des charges/revenus fixes (les items hebdomadaires comptent 4 ou 5 fois selon le mois)
  const totalOf = (type: string) => fixed.filter((f: any) => f.type === type)
    .reduce((s: number, f: any) => s + fixedItemMonthlyAmount(f, monthKey), 0)
  const chargesTotal = totalOf('charge')
  const incomeTotal = totalOf('income')

  // Créer les enveloppes système manquantes (nouveau mois, ou mois antérieur à l'ajout d'une enveloppe)
  let envList: any[] = envs.filter(inMonth)
  const missing = DEFAULT_ENVELOPES.filter(d => !envList.some((e: any) => e.slug === d.slug))
  if (missing.length > 0) {
    const created = await Promise.all(missing.map(d => createOnce(`envelope:${m.id}:${d.slug}`, () =>
      pb.collection('envelopes').create({ month_id: m.id, ...d, budget: 0, is_system: true })
    )))
    envList = [...envList, ...created].sort((a: any, b: any) => a.position - b.position)
  }

  // Budgets dérivés :
  // - charges = total des charges fixes ;
  // - courses = budget prévisionnel réglé sur la page Courses (month.courses_budget) ;
  // - épargne = montant défini manuellement, jamais recalculé ;
  // - plaisir = ce qu'il reste une fois charges, épargne et courses retirés du revenu.
  const coursesBudget = m.courses_budget ?? 0
  const epargneBudget = envList.find((e: any) => e.slug === 'epargne')?.budget ?? 0
  const derived: Record<string, number> = {
    charges: chargesTotal,
    courses: coursesBudget,
    plaisir: Math.max(0, incomeTotal - chargesTotal - epargneBudget - coursesBudget),
  }
  const latest = isLatest()
  const synced = new Set<string>()
  envList = envList.map((e: any) => {
    const budget = derived[e.slug]
    if (budget === undefined || synced.has(e.slug)) return e
    synced.add(e.slug)
    if (e.budget === budget) return e
    if (latest) saveDerived('envelopes', e.id, { budget })
    return { ...e, budget }
  })
  if (m.income !== incomeTotal) {
    if (latest) saveDerived('months', m.id, { income: incomeTotal })
    m = { ...m, income: incomeTotal }
  }

  return {
    month: m,
    envelopes: envList,
    transactions: txs.filter(inMonth).map(withCategoryAlias),
    planned: pln.filter(inMonth).map(withCategoryAlias),
    fixedItems: fixed,
    fixedItemStatuses: statuses,
  }
}

export function useMonthData(monthKey: string, workspaceId: string) {
  const key = `${workspaceId}:${monthKey}`
  // L'état garde la clé du mois chargé : jamais les données d'un mois sous le titre d'un autre
  const [state, setState] = useState<{ key: string; data: MonthData | null; error: string | null }>(
    () => ({ key, data: cache.get(key) ?? null, error: null })
  )
  const requestId = useRef(0)

  const fetchData = useCallback(async () => {
    const id = ++requestId.current
    const isLatest = () => id === requestId.current
    try {
      const data = await loadMonth(monthKey, workspaceId, isLatest)
      // Une réponse dépassée par une demande plus récente est ignorée
      if (!isLatest()) return
      cache.set(key, data)
      setState({ key, data, error: null })
    } catch (err: any) {
      console.error('useMonthData fetchData error:', err)
      if (!isLatest()) return
      setState({ key, data: cache.get(key) ?? null, error: err?.message ?? 'Erreur de chargement des données' })
    }
  }, [key, monthKey, workspaceId])

  useEffect(() => {
    fetchData()
    return () => { requestId.current++ }
  }, [fetchData])

  // Une opération ajoutée ailleurs (ajout rapide de la barre de navigation) : on recharge.
  useEffect(() => {
    const onChange = () => { fetchData() }
    window.addEventListener('moni:data-changed', onChange)
    return () => window.removeEventListener('moni:data-changed', onChange)
  }, [fetchData])

  const current = state.key === key
  const data = (current ? state.data : null) ?? cache.get(key) ?? null
  const error = current ? state.error : null

  return { ...(data ?? EMPTY), loading: !data && !error, error, refetch: fetchData }
}
