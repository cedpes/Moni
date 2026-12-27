// ─────────────────────────────────────────────────────────
// Wrapped : le récap de fin d'année
//
// Mêmes règles que le Bilan (dépenses = transactions hors enveloppes "charges" et
// "epargne", courses incluses), mais seuls les mois où des dépenses ont été saisies
// comptent : les charges fixes "depuis toujours" ne gonflent pas les mois d'avant Moni.
// ─────────────────────────────────────────────────────────
import { fixedItemMonthlyAmount, getMonthLabel, WEEKDAY_NAMES } from '@/lib/utils'
import { fixedItemsForMonth } from '@/lib/utils/monthLock'
import { computeBilan, MONTH_LABELS_SHORT } from '@/lib/utils/bilan'

export interface WrappedSource {
  year: number
  monthRecords: any[]
  fixedItems: any[]
  envelopes: any[]
  transactions: any[]
}

interface Ranked { name: string; icon: string; total: number; count: number }

export interface Wrapped {
  year: number
  firstMonth: string // libellé du premier mois suivi
  monthsTracked: number
  total: number
  count: number
  average: number
  categories: Ranked[]
  courses: { total: number; count: number; topStore: Ranked } | null
  biggest: { label: string; amount: number; date: string }
  favorite: Ranked | null // libellé le plus fréquent, hors courses (3 fois minimum)
  months: { label: string; total: number; tracked: boolean }[]
  topMonth: { label: string; total: number }
  calmMonth: { label: string; total: number } | null
  weekday: { name: string; share: number; totals: number[] }
  quietDays: number
  longestQuiet: number
  charges: { total: number; top: Ranked[] } | null
  savings: { total: number; rate: number } | null
  profile: { icon: string; title: string; reason: string }
}

const DAY = 86_400_000
const round2 = (n: number) => Math.round(n * 100) / 100
const dayOf = (t: any) => String(t.date ?? '').slice(0, 10)
const utc = (day: string) => Date.parse(`${day}T00:00:00Z`)
const sum = (list: any[]) => round2(list.reduce((s, t) => s + (Number(t.amount) || 0), 0))

function rank(list: any[], keyOf: (t: any) => { name: string; icon: string }, by: 'total' | 'count' = 'total'): Ranked[] {
  const groups = new Map<string, Ranked>()
  for (const t of list) {
    const { name, icon } = keyOf(t)
    const id = name.trim().toLowerCase()
    const g = groups.get(id) ?? { name: name.trim(), icon, total: 0, count: 0 }
    g.total = round2(g.total + (Number(t.amount) || 0)); g.count++
    groups.set(id, g)
  }
  return [...groups.values()].sort((a, b) => b[by] - a[by] || b.total - a.total)
}

// Année mise en avant : celle en cours en décembre, la précédente en janvier, sinon aucune.
export function wrappedSeason(today = new Date()): number | null {
  if (today.getMonth() === 11) return today.getFullYear()
  if (today.getMonth() === 0) return today.getFullYear() - 1
  return null
}

function pickProfile(p: { rate: number; weekend: number; average: number; topName: string; topIcon: string; topShare: number; quietShare: number }) {
  const pct = (n: number) => `${Math.round(n * 100)} %`
  if (p.rate >= 0.2) return { icon: '🐜', title: 'La fourmi', reason: `Tu as mis de côté ${pct(p.rate)} de tes revenus.` }
  if (p.weekend >= 0.45) return { icon: '🎉', title: 'Team week-end', reason: `${pct(p.weekend)} de tes dépenses tombent un samedi ou un dimanche.` }
  if (p.quietShare >= 0.6) return { icon: '🧘', title: 'Le zen', reason: `${pct(p.quietShare)} de tes journées sans la moindre dépense.` }
  if (p.topShare >= 0.4) return { icon: p.topIcon, title: 'Le passionné', reason: `${p.topName} représente à lui seul ${pct(p.topShare)} de tes dépenses.` }
  if (p.average < 20) return { icon: '🐿️', title: "L'écureuil", reason: 'Beaucoup de petits achats, rarement de gros.' }
  return { icon: '⚖️', title: "L'équilibriste", reason: 'Aucune catégorie ne prend le dessus : tu répartis bien.' }
}

export function computeWrapped(source: WrappedSource, today = new Date()): Wrapped | null {
  const { year, monthRecords, fixedItems } = source
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const lastDay = todayKey < `${year}-12-31` ? todayKey : `${year}-12-31`
  const spent = source.transactions.filter(t =>
    t.envelope_slug !== 'charges' && t.envelope_slug !== 'epargne' && Number(t.amount) > 0
    && dayOf(t) >= `${year}-01-01` && dayOf(t) <= lastDay)
  if (spent.length === 0) return null

  const total = sum(spent)
  const average = round2(total / spent.length)

  const categories = rank(spent, t => t.envelope_slug === 'courses'
    ? { name: 'Courses', icon: '🛒' }
    : { name: t.expand?.category_id?.name ?? 'Sans catégorie', icon: t.expand?.category_id?.icon || '📦' })

  const groceries = spent.filter(t => t.envelope_slug === 'courses')
  const courses = groceries.length
    ? { total: sum(groceries), count: groceries.length, topStore: rank(groceries, t => ({ name: t.label || 'Courses', icon: '🛒' }), 'count')[0] }
    : null

  const big = spent.reduce((a, b) => (Number(b.amount) > Number(a.amount) ? b : a))
  const fav = rank(spent.filter(t => t.envelope_slug !== 'courses' && t.label),
    t => ({ name: t.label, icon: t.expand?.category_id?.icon || '💸' }), 'count')[0]

  // Mois
  const months = MONTH_LABELS_SHORT.map((label, i) => {
    const key = `${year}-${String(i + 1).padStart(2, '0')}`
    const list = spent.filter(t => dayOf(t).startsWith(key))
    return { key, label, total: sum(list), tracked: list.length > 0 }
  })
  const tracked = months.filter(m => m.tracked)
  const byTotal = [...tracked].sort((a, b) => b.total - a.total)
  const name = (key: string) => getMonthLabel(key).split(' ')[0]
  // Le premier mois suivi et le mois en cours sont souvent incomplets : pas de « mois le plus calme » injuste
  const complete = byTotal.filter(m => m.key !== tracked[0].key && m.key !== todayKey.slice(0, 7) && m.key !== byTotal[0].key)
  const calm = complete[complete.length - 1]

  // Jours de la semaine (0 = lundi)
  const totals = Array<number>(7).fill(0)
  spent.forEach(t => { totals[(new Date(utc(dayOf(t))).getUTCDay() + 6) % 7] += Number(t.amount) })
  const topDay = totals.indexOf(Math.max(...totals))

  // Jours sans dépense, du premier jour suivi à aujourd'hui (ou au 31 décembre)
  const days = [...new Set(spent.map(dayOf))].sort()
  const span = Math.round((utc(lastDay) - utc(days[0])) / DAY) + 1
  const quietDays = span - days.length
  const stops = [...days.map(utc), utc(lastDay) + DAY]
  const longestQuiet = Math.max(...stops.slice(1).map((d, i) => Math.round((d - stops[i]) / DAY) - 1), 0)

  // Charges fixes et épargne, sur les mois suivis
  const paid = tracked.flatMap(m => fixedItemsForMonth(monthRecords.find(r => r.month_key === m.key) ?? null, fixedItems, m.key)
    .filter((f: any) => f.type === 'charge')
    .map((f: any) => ({ name: f.name, icon: f.icon || '🏠', amount: fixedItemMonthlyAmount(f, m.key) })))
  const chargesTop = rank(paid, f => ({ name: f.name, icon: f.icon }))

  const keys = new Set(tracked.map(m => m.key))
  const bilan = computeBilan({ ...source, today }).months.filter(m => keys.has(m.monthKey))
  const saved = round2(bilan.reduce((s, m) => s + m.epargne, 0))
  const income = bilan.reduce((s, m) => s + m.revenus, 0)
  const rate = income > 0 ? saved / income : 0

  return {
    year, total, average, categories, courses,
    firstMonth: name(tracked[0].key),
    monthsTracked: tracked.length,
    count: spent.length,
    biggest: { label: big.label || 'Dépense', amount: Number(big.amount), date: dayOf(big) },
    favorite: fav && fav.count >= 3 ? fav : null,
    months,
    topMonth: { label: name(byTotal[0].key), total: byTotal[0].total },
    calmMonth: calm ? { label: name(calm.key), total: calm.total } : null,
    weekday: { name: WEEKDAY_NAMES[topDay], share: totals[topDay] / total, totals },
    quietDays, longestQuiet,
    charges: paid.length ? { total: sum(paid), top: chargesTop.slice(0, 3) } : null,
    savings: saved > 0 ? { total: saved, rate } : null,
    profile: pickProfile({
      rate, average, weekend: (totals[5] + totals[6]) / total,
      topName: categories[0].name, topIcon: categories[0].icon, topShare: categories[0].total / total,
      quietShare: quietDays / span,
    }),
  }
}
