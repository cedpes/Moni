// ─────────────────────────────────────────────────────────
// Export mensuel au format CSV
//
// Fichier pensé pour Excel / Numbers en français :
//   - séparateur « ; », décimales avec virgule, dates JJ/MM/AAAA
//   - BOM UTF-8 en tête (sinon Excel affiche mal les accents)
// Les textes venant de la base sont neutralisés contre l'injection de formules
// (une cellule commençant par = + - @ serait interprétée par le tableur).
//
// Les totaux de la synthèse reprennent exactement les calculs de la page Budget (vue Réel).
// ─────────────────────────────────────────────────────────
import { fixedItemMonthlyAmount, getMonthLabel, isWeeklyDueDay, isoWeekdayFromDueDay, WEEKDAY_NAMES } from '@/lib/utils'

export interface MonthExportData {
  monthKey: string
  envelopes: any[]
  transactions: any[]
  planned: any[]
  fixedItems: any[]
  fixedItemStatuses: any[]
}

const SEP = ';'

function textCell(value: unknown): string {
  let s = String(value ?? '').replace(/\r?\n/g, ' ').trim()
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[";]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function amountCell(value: number): string {
  const n = Number.isFinite(value) ? value : 0
  return (Math.round(n * 100) / 100).toFixed(2).replace('.', ',')
}

// "2026-11-05 00:00:00.000Z" ou "2026-11-05" → "05/11/2026"
function dateCell(value: unknown): string {
  const s = String(value ?? '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return ''
  const [y, m, d] = s.split('-')
  return `${d}/${m}/${y}`
}

// Date (ou rythme) d'un revenu / d'une charge fixe pour le mois exporté
function fixedItemWhen(item: any, monthKey: string): string {
  const day = Number(item.due_day)
  if (!Number.isFinite(day) || day === 0) return ''
  if (isWeeklyDueDay(day)) return `Chaque ${WEEKDAY_NAMES[isoWeekdayFromDueDay(day) - 1]?.toLowerCase() ?? ''}`
  const [y, m] = monthKey.split('-').map(Number)
  const dim = new Date(y, m, 0).getDate()
  const d = day > 0 ? Math.min(day, dim) : Math.max(1, dim + day + 1)
  return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`
}

export function monthExportFilename(monthKey: string): string {
  return `moni-${monthKey}.csv`
}

export function buildMonthCsv(data: MonthExportData): string {
  const { monthKey, envelopes, transactions, planned, fixedItems, fixedItemStatuses } = data
  const [y, m] = monthKey.split('-').map(Number)
  const mm = String(m).padStart(2, '0')
  const monthStart = `${y}-${mm}-01`
  const monthEnd = `${y}-${mm}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`
  const inMonth = (t: any) => {
    const d = String(t.date ?? '').slice(0, 10)
    return d >= monthStart && d <= monthEnd
  }

  const envName = new Map<string, string>((envelopes ?? []).map((e: any) => [e.slug, e.name]))
  const doneIds = new Set((fixedItemStatuses ?? []).filter((s: any) => s.is_done).map((s: any) => s.fixed_item_id))
  const txs = (transactions ?? []).filter(inMonth)
    .sort((a: any, b: any) => String(a.date).localeCompare(String(b.date)))

  const rows: string[][] = [['Type', 'Date', 'Libellé', 'Catégorie', 'Montant', 'Statut']]

  for (const f of (fixedItems ?? []).filter((f: any) => f.type === 'income')) {
    rows.push(['Revenu', fixedItemWhen(f, monthKey), textCell(f.name), textCell(f.is_exceptional ? 'Exceptionnel' : 'Revenu fixe'),
      amountCell(fixedItemMonthlyAmount(f, monthKey)), ''])
  }
  for (const f of (fixedItems ?? []).filter((f: any) => f.type === 'charge')) {
    rows.push(['Charge fixe', fixedItemWhen(f, monthKey), textCell(f.name), textCell(f.category ?? ''),
      amountCell(fixedItemMonthlyAmount(f, monthKey)), doneIds.has(f.id) ? 'Payée' : 'À payer'])
  }
  for (const t of txs) {
    const slug = t.envelope_slug
    const type = slug === 'courses' ? 'Courses' : slug === 'epargne' ? 'Épargne' : slug === 'charges' ? 'Charge' : 'Dépense'
    const cat = t.categories?.name ?? (slug && slug !== 'courses' && slug !== 'epargne' ? envName.get(slug) ?? '' : '')
    rows.push([type, dateCell(t.date), textCell(t.label), textCell(cat), amountCell(t.amount), 'Réalisée'])
  }
  // Prévisionnel encore à venir (un prévisionnel validé est déjà une dépense ci-dessus)
  for (const p of (planned ?? []).filter((p: any) => !p.is_validated)) {
    rows.push(['Prévu', '', textCell(p.label), textCell(p.categories?.name ?? ''), amountCell(p.amount), 'À venir'])
  }

  // Synthèse — mêmes formules que la page Budget, vue « Réel »
  const income = (fixedItems ?? []).filter((f: any) => f.type === 'income').reduce((s: number, f: any) => s + fixedItemMonthlyAmount(f, monthKey), 0)
  const chargesAll = (fixedItems ?? []).filter((f: any) => f.type === 'charge').reduce((s: number, f: any) => s + fixedItemMonthlyAmount(f, monthKey), 0)
  const chargesPaid = (fixedItems ?? []).filter((f: any) => f.type === 'charge' && doneIds.has(f.id)).reduce((s: number, f: any) => s + fixedItemMonthlyAmount(f, monthKey), 0)
  const variable = txs.filter((t: any) => !['charges', 'epargne', 'courses'].includes(t.envelope_slug)).reduce((s: number, t: any) => s + t.amount, 0)
  const courses = txs.filter((t: any) => t.envelope_slug === 'courses').reduce((s: number, t: any) => s + t.amount, 0)
  const epargne = (envelopes ?? []).find((e: any) => e.slug === 'epargne')?.budget ?? 0
  const restant = income - chargesPaid - variable - courses - epargne

  rows.push([], [`Synthèse ${textCell(getMonthLabel(monthKey))}`])
  for (const [label, value] of [
    ['Revenus', income],
    ['Charges fixes prévues', chargesAll],
    ['Charges fixes payées', chargesPaid],
    ['Dépenses variables', variable],
    ['Courses', courses],
    ['Épargne', epargne],
    ['Restant réel', restant],
  ] as [string, number][]) {
    rows.push(['Total', '', label, '', amountCell(value), ''])
  }

  return '﻿' + rows.map(r => r.join(SEP)).join('\r\n') + '\r\n'
}
