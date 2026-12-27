import { fmt } from '@/lib/utils'
import type { Wrapped } from '@/lib/utils/wrapped'

// Lignes du récap, communes à la dernière page et à l'image partagée.
// Sans les montants, l'image peut être envoyée sans dévoiler son budget.
export function recapRows(w: Wrapped, showAmounts: boolean): [string, string][] {
  const amount = (text: string, value: number) => (showAmounts ? `${text} · ${fmt(value)}` : text)
  const rows: [string, string][] = [
    ['Dépenses', amount(`${w.count} opérations`, w.total)],
    ['Catégorie n° 1', amount(w.categories[0].name, w.categories[0].total)],
  ]
  if (w.courses) rows.push(['Magasin préféré', `${w.courses.topStore.name} · ${w.courses.topStore.count} fois`])
  rows.push(
    ['Mois le plus chargé', amount(w.topMonth.label, w.topMonth.total)],
    ['Jour favori', w.weekday.name],
    ['Jours sans dépense', String(w.quietDays)],
  )
  if (w.savings) rows.push(['Épargne', showAmounts ? fmt(w.savings.total) : `${Math.round(w.savings.rate * 100)} % des revenus`])
  return rows
}

export async function wrappedImage(w: Wrapped, showAmounts: boolean): Promise<File> {
  await document.fonts.ready
  const css = getComputedStyle(document.documentElement)
  // next/font déclare ses variables sur <html> ou <body> selon le layout
  const family = (name: string) => css.getPropertyValue(name).trim() || getComputedStyle(document.body).getPropertyValue(name).trim() || 'system-ui'
  const display = family('--font-bricolage')
  const sans = family('--font-manrope')

  const W = 1080, H = 1920, X = 90
  const canvas = document.createElement('canvas')
  canvas.width = W; canvas.height = H
  const c = canvas.getContext('2d')!
  // Réduit la taille jusqu'à tenir dans la largeur, puis coupe si un nom est vraiment trop long
  const text = (s: string, y: number, size: number, weight: number, font: string, color: string) => {
    const max = W - 2 * X
    c.fillStyle = color
    do { c.font = `${weight} ${size}px ${font}`; size -= 2 } while (c.measureText(s).width > max && size > 34)
    while (c.measureText(s).width > max) s = `${s.slice(0, -2).trimEnd()}…`
    c.fillText(s, X, y)
  }

  c.fillStyle = '#c8f169'; c.fillRect(0, 0, W, H)
  text(`Mon année ${w.year}`, 210, 92, 800, display, '#0d0e11')
  text(`${w.profile.icon} ${w.profile.title}`, 310, 56, 700, sans, '#0d0e11')

  const rows = recapRows(w, showAmounts)
  const step = Math.min(200, 1360 / rows.length)
  rows.forEach(([label, value], i) => {
    const y = 420 + i * step
    c.fillStyle = 'rgba(13,14,17,0.18)'; c.fillRect(X, y, W - 2 * X, 3)
    text(label, y + 62, 34, 600, sans, 'rgba(13,14,17,0.72)')
    text(value, y + 128, 56, 800, display, '#0d0e11')
  })
  text('Moni', H - 70, 44, 800, display, '#0d0e11')

  const blob = await new Promise<Blob>((ok, ko) => canvas.toBlob(b => (b ? ok(b) : ko(new Error('Image vide'))), 'image/png'))
  return new File([blob], `moni-wrapped-${w.year}.png`, { type: 'image/png' })
}
