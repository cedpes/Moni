'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Share2, X } from 'lucide-react'
import { createClient } from '@/lib/pocketbase/client'
import { useActions } from '@/hooks/useActions'
import { fmt } from '@/lib/utils'
import { computeWrapped, type Wrapped, type WrappedSource } from '@/lib/utils/wrapped'
import { recapRows, wrappedImage } from '@/lib/utils/wrappedImage'

const INK = '#0d0e11'
const LIME = '#c8f169'
const HOLD_MS = 300 // au-delà, l'appui sert à mettre en pause et ne change pas de page

interface Slide { id: string; bg: string; fg: string; body: ReactNode }

const euros = (n: number) => fmt(Math.round(n))
const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`

async function loadYear(workspaceId: string, year: number): Promise<WrappedSource> {
  const pb = createClient()
  const [monthRecords, fixedItems, transactions, envelopes] = await Promise.all([
    pb.collection('months').getFullList({ filter: pb.filter('workspace_id={:w} && month_key~{:y}', { w: workspaceId, y: `${year}-` }) }),
    pb.collection('fixed_items').getFullList({ filter: pb.filter('workspace_id={:w} && is_active=true', { w: workspaceId }) }),
    pb.collection('transactions').getFullList({
      filter: pb.filter('workspace_id={:w} && date>={:a} && date<={:b}', { w: workspaceId, a: `${year}-01-01`, b: `${year}-12-31 23:59:59` }),
      expand: 'category_id',
    }),
    pb.collection('envelopes').getFullList({
      filter: pb.filter('slug="epargne" && month_id.workspace_id={:w} && month_id.month_key~{:y}', { w: workspaceId, y: `${year}-` }),
    }),
  ])
  return { year, monthRecords, fixedItems, transactions, envelopes }
}

function Kicker({ children }: { children: ReactNode }) {
  return <p className="wrapped-in text-[18px] font-semibold leading-snug">{children}</p>
}
function Big({ children, size = 60 }: { children: ReactNode; size?: number }) {
  return (
    <p className="wrapped-in font-display font-bold leading-[1.02] [overflow-wrap:anywhere]"
      style={{ fontSize: `min(${size}px, ${size / 4}vw)`, animationDelay: '.15s' }}>{children}</p>
  )
}
function Note({ children }: { children: ReactNode }) {
  return <p className="wrapped-in text-[17px] font-medium leading-relaxed" style={{ animationDelay: '.45s' }}>{children}</p>
}
function Bars({ items }: { items: { label: string; value: number; strong: boolean }[] }) {
  const max = Math.max(...items.map(i => i.value), 1)
  return (
    <div aria-hidden="true" className="flex items-end gap-1.5 h-[170px]">
      {items.map((it, i) => (
        <div key={i} className="flex-1 min-w-0 h-full flex flex-col justify-end items-center gap-2">
          <div className="wrapped-bar w-full rounded-[6px] bg-current"
            style={{ height: `${Math.max(2, (it.value / max) * 82)}%`, opacity: it.strong ? 1 : 0.35, animationDelay: `${0.3 + i * 0.05}s` }} />
          <span className="text-[12px] font-bold">{it.label}</span>
        </div>
      ))}
    </div>
  )
}
function Ranking({ rows }: { rows: { name: string; icon: string; total: number }[] }) {
  return (
    <ol className="space-y-4">
      {rows.map((r, i) => (
        <li key={r.name} className="wrapped-in" style={{ animationDelay: `${0.2 + i * 0.12}s` }}>
          <div className="flex items-baseline gap-3 font-display font-bold" style={{ fontSize: i === 0 ? 28 : 20 }}>
            <span aria-hidden="true">{r.icon}</span>
            <span className="flex-1 min-w-0 truncate">{r.name}</span>
            <span>{euros(r.total)}</span>
          </div>
          <div aria-hidden="true" className="h-1.5 mt-1.5 rounded-full bg-current" style={{ width: `${Math.max(2, (r.total / rows[0].total) * 100)}%` }} />
        </li>
      ))}
    </ol>
  )
}

function buildSlides(w: Wrapped): Slide[] {
  const slides: Slide[] = [
    {
      id: 'intro', bg: LIME, fg: INK, body: <>
        <Big size={84}>Ton année {w.year}</Big>
        <Note>{w.monthsTracked > 1
          ? `${w.monthsTracked} mois de dépenses dans Moni, depuis ${w.firstMonth.toLowerCase()}. On rembobine.`
          : `Ton premier mois de dépenses dans Moni : ${w.firstMonth.toLowerCase()}.`}</Note>
      </>,
    },
    {
      id: 'total', bg: INK, fg: LIME, body: <>
        <Kicker>Hors charges fixes, tu as dépensé</Kicker>
        <Big size={76}>{euros(w.total)}</Big>
        <Note>En {plural(w.count, 'opération')}, soit {fmt(w.average)} en moyenne à chaque fois.</Note>
      </>,
    },
    {
      id: 'categories', bg: '#fb923c', fg: INK, body: <>
        <Kicker>{w.categories.length > 1 ? 'Là où ton argent est parti' : 'Une seule catégorie cette année'}</Kicker>
        <Ranking rows={w.categories.slice(0, 5)} />
      </>,
    },
  ]
  if (w.courses) slides.push({
    id: 'courses', bg: '#f5c451', fg: INK, body: <>
      <Kicker>Ton magasin de l&apos;année</Kicker>
      <Big>{w.courses.topStore.name}</Big>
      <Note>{plural(w.courses.topStore.count, 'passage')} et {euros(w.courses.topStore.total)}. Tous magasins confondus : {euros(w.courses.total)} de courses en {plural(w.courses.count, 'passage')}.</Note>
    </>,
  })
  slides.push({
    id: 'biggest', bg: '#3b3fb6', fg: '#ffffff', body: <>
      <Kicker>Ta plus grosse dépense</Kicker>
      <Big>{w.biggest.label}</Big>
      <Note>{fmt(w.biggest.amount)}, le {new Date(`${w.biggest.date}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}.
        {w.favorite && <> Et la plus fréquente : {w.favorite.name}, {w.favorite.count} fois.</>}</Note>
    </>,
  })
  if (w.monthsTracked > 1) slides.push({
    id: 'months', bg: '#60a5fa', fg: INK, body: <>
      <Kicker>Ton mois le plus chargé</Kicker>
      <Big>{w.topMonth.label}</Big>
      <Bars items={w.months.map(m => ({ label: m.label[0], value: m.total, strong: m.total === w.topMonth.total }))} />
      <Note>{euros(w.topMonth.total)} dépensés{w.calmMonth ? `, contre ${euros(w.calmMonth.total)} en ${w.calmMonth.label.toLowerCase()}, ton mois le plus calme.` : '.'}</Note>
    </>,
  })
  slides.push({
    id: 'rhythm', bg: '#2dd4bf', fg: INK, body: <>
      <Kicker>Ton jour de dépense</Kicker>
      <Big>Le {w.weekday.name.toLowerCase()}</Big>
      <Bars items={w.weekday.totals.map((v, i) => ({ label: 'LMMJVSD'[i], value: v, strong: v === Math.max(...w.weekday.totals) }))} />
      <Note>{Math.round(w.weekday.share * 100)} % de tes dépenses.
        {w.quietDays > 0 && ` Tu as aussi eu ${plural(w.quietDays, 'jour')} sans rien dépenser${w.longestQuiet > 1 ? `, dont ${w.longestQuiet} d'affilée` : ''}.`}</Note>
    </>,
  })
  if (w.charges) slides.push({
    id: 'charges', bg: INK, fg: '#ffffff', body: <>
      <Kicker>Tes charges fixes, elles, ont coûté</Kicker>
      <Big>{euros(w.charges.total)}</Big>
      <Ranking rows={w.charges.top} />
    </>,
  })
  if (w.savings) slides.push({
    id: 'savings', bg: LIME, fg: INK, body: <>
      <Kicker>Tu as prévu de mettre de côté</Kicker>
      <Big size={76}>{euros(w.savings.total)}</Big>
      <Note>{w.savings.rate > 0 ? `${Math.round(w.savings.rate * 100)} % de tes revenus, d'après ton enveloppe Épargne.` : "D'après ton enveloppe Épargne."}</Note>
    </>,
  })
  slides.push({
    id: 'profile', bg: '#3b3fb6', fg: '#ffffff', body: <>
      <Kicker>Ton profil {w.year}</Kicker>
      <p aria-hidden="true" className="wrapped-in text-[88px] leading-none">{w.profile.icon}</p>
      <Big>{w.profile.title}</Big>
      <Note>{w.profile.reason}</Note>
    </>,
  })
  return slides
}

function Recap({ w }: { w: Wrapped }) {
  const [showAmounts, setShowAmounts] = useState(false)
  const { saving, run } = useActions()

  async function share() {
    const file = await wrappedImage(w, showAmounts)
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] })
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') throw err // partage annulé : rien à signaler
      }
      return
    }
    // Pas de partage natif (ordinateur, accès en HTTP) : on télécharge l'image
    const url = URL.createObjectURL(file)
    const a = document.createElement('a')
    a.href = url; a.download = file.name; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }

  return (
    <>
      <div>
        <h2 className="font-display text-[36px] font-bold leading-tight">Mon année {w.year}</h2>
        <p className="text-[18px] font-semibold">{w.profile.icon} {w.profile.title}</p>
      </div>
      <dl>
        {recapRows(w, showAmounts).map(([label, value]) => (
          <div key={label} className="py-2 border-t border-black/20">
            <dt className="text-[12px] font-semibold">{label}</dt>
            <dd className="font-display text-[19px] font-bold truncate">{value}</dd>
          </div>
        ))}
      </dl>
      {/* Au-dessus des zones de navigation */}
      <div className="relative z-20 space-y-3">
        <label className="flex items-center gap-3 h-11 text-[15px] font-semibold">
          <input type="checkbox" checked={showAmounts} onChange={e => setShowAmounts(e.target.checked)} className="w-5 h-5 accent-[#0d0e11] [color-scheme:light]" />
          Afficher les montants
        </label>
        <button onClick={() => run('save', share)} disabled={saving}
          className="w-full h-14 rounded-[18px] bg-[#0d0e11] text-[#c8f169] text-[16px] font-bold flex items-center justify-center gap-2 disabled:opacity-50">
          {saving ? <Loader2 size={18} className="animate-spin" /> : <Share2 size={18} />}Partager l&apos;image
        </button>
      </div>
    </>
  )
}

export default function WrappedShell({ workspaceId, year }: { workspaceId: string; year: number }) {
  const router = useRouter()
  const [wrapped, setWrapped] = useState<Wrapped | null | undefined>(undefined) // undefined = en chargement
  const [failed, setFailed] = useState(false)
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const pressedAt = useRef(0)

  useEffect(() => {
    let alive = true
    loadYear(workspaceId, year)
      .then(data => { if (alive) setWrapped(computeWrapped(data)) })
      .catch(err => { console.error('Wrapped load error:', err); if (alive) setFailed(true) })
    return () => { alive = false }
  }, [workspaceId, year])

  const slides = useMemo<Slide[]>(() => wrapped
    ? [...buildSlides(wrapped), { id: 'recap', bg: LIME, fg: INK, body: <Recap w={wrapped} /> }]
    : [], [wrapped])
  const last = slides.length - 1

  const close = useCallback(() => router.push('/budget'), [router])
  const go = useCallback((step: number) => setIndex(i => Math.min(Math.max(i + step, 0), Math.max(last, 0))), [last])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(1)
      else if (e.key === 'ArrowLeft') go(-1)
      else if (e.key === 'Escape') close()
    }
    document.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow }
  }, [go, close])

  const slide = slides[index]
  const press = {
    onPointerDown: () => { pressedAt.current = Date.now(); setPaused(true) },
    onPointerUp: () => setPaused(false),
    onPointerLeave: () => setPaused(false),
    onPointerCancel: () => setPaused(false),
  }
  // Clic au clavier : pas de pointeur, pressedAt vaut 0
  const tap = (step: number) => {
    const held = pressedAt.current > 0 && Date.now() - pressedAt.current > HOLD_MS
    pressedAt.current = 0
    if (!held) go(step)
  }

  return (
    <div role="dialog" aria-modal="true" aria-label={`Wrapped ${year}`}
      className="fixed inset-0 z-[75] select-none transition-colors duration-300"
      style={{ background: slide?.bg ?? INK, color: slide?.fg ?? '#ffffff', WebkitTouchCallout: 'none' }}>
      <div className="relative mx-auto h-full max-w-lg flex flex-col"
        style={{ paddingTop: 'calc(env(safe-area-inset-top) + 12px)', paddingBottom: 'calc(env(safe-area-inset-bottom) + 24px)' }}>
        <div className="px-4">
          <div aria-hidden="true" className="flex gap-1">
            {slides.map((s, i) => (
              <span key={s.id} className="relative flex-1 h-1 rounded-full overflow-hidden">
                <span className="absolute inset-0 bg-current opacity-25" />
                {i < index && <span className="absolute inset-0 bg-current" />}
                {i === index && (
                  <span className={`absolute inset-0 bg-current ${i < last ? 'wrapped-progress' : ''}`}
                    style={{ animationPlayState: paused ? 'paused' : 'running' }}
                    onAnimationEnd={() => go(1)} />
                )}
              </span>
            ))}
          </div>
          <div className="flex items-center justify-between h-14">
            <span className="font-display text-[16px] font-bold">Moni Wrapped</span>
            <button onClick={close} aria-label="Fermer" className="relative z-20 w-11 h-11 -mr-2 flex items-center justify-center"><X size={24} /></button>
          </div>
        </div>

        {slide ? (
          <>
            <button aria-label="Page précédente" disabled={index === 0} onClick={() => tap(-1)} {...press}
              className={`absolute z-10 left-0 top-20 bottom-0 outline-offset-[-6px] ${index === last ? 'w-7' : 'w-1/3'}`} />
            {/* Sur le récap, le centre reste libre pour défiler sur un petit écran */}
            <button aria-label="Page suivante" disabled={index === last} onClick={() => tap(1)} {...press}
              className={`absolute z-10 right-0 top-20 bottom-0 outline-offset-[-6px] ${index === last ? 'w-7' : 'w-2/3'}`} />
            <div key={slide.id} aria-live="polite" className="flex-1 min-h-0 overflow-y-auto px-7 flex flex-col">
              <div className="my-auto py-4 space-y-6">{slide.body}</div>
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center gap-5 px-8 text-center">
            {failed ? <p role="alert" className="text-[16px]">Impossible de charger ton année. Vérifie ta connexion et réessaie.</p>
              : wrapped === null ? <p className="text-[16px]">Aucune dépense enregistrée en {year}.</p>
              : <Loader2 size={32} className="animate-spin" aria-label="Chargement" />}
            {(failed || wrapped === null) && (
              <button onClick={close} className="h-12 px-6 rounded-[14px] bg-accent text-accent-ink font-semibold">Retour au budget</button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
