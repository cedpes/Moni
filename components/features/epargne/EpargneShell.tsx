'use client'

import { useState, useEffect } from 'react'
import { createClient } from '@/lib/pocketbase/client'
import { useActions } from '@/hooks/useActions'
import { useMonthData } from '@/hooks/useMonthData'
import { useMonth } from '@/lib/context/MonthContext'
import MonthPicker from '@/components/ui/MonthPicker'
import { fmt, tileBg } from '@/lib/utils'
import { depositToSavings, FreeSavingsError, freeSavingsId, loadSavings } from '@/lib/utils/savings'
import DonutChart from '@/components/ui/DonutChart'
import { Plus, X, Loader2 } from 'lucide-react'

interface Props { workspaceId: string }

interface Goal {
  id: string
  name: string
  icon: string
  color: string | null
  target_amount: number // 0 = épargne libre, sans objectif
  current_amount: number
  target_date: string | null
  is_active: boolean
}

function fmtDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
}

const ICONS = ['💰', '🏖️', '🚨', '🏠', '🚗', '🎓', '🎁', '✈️']
const COLORS = ['#fff8e6', '#e8f4ff', '#f3f0ff', '#e8faf0', '#fef0f5', '#fff3e0']

export default function EpargneShell({ workspaceId }: Props) {
  const [goals, setGoals] = useState<Goal[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [freeError, setFreeError] = useState<string | null>(null)
  const [showModal, setShowModal] = useState(false)
  const [editItem, setEditItem] = useState<Goal | null>(null)
  const [contribFor, setContribFor] = useState<Goal | null>(null)
  const [contribAmount, setContribAmount] = useState('')
  const [inEnvelope, setInEnvelope] = useState(true)
  // Enveloppe Épargne du mois affiché : les versements s'y ajoutent
  const { monthKey, monthLabel } = useMonth()
  const { envelopes, refetch: refetchMonth } = useMonthData(monthKey, workspaceId)
  const envelope = envelopes.find((e: any) => e.slug === 'epargne') ?? null
  const { saving, run } = useActions()

  const [fName, setFName] = useState('')
  const [fTarget, setFTarget] = useState('')
  const [fCurrent, setFCurrent] = useState('')
  const [fIcon, setFIcon] = useState('💰')
  const [fColor, setFColor] = useState('#fff8e6')
  const [fTargetDate, setFTargetDate] = useState('')

  async function fetchData() {
    setError(null)
    setFreeError(null)
    try {
      const pb = createClient()
      const items = await loadSavings(pb, workspaceId)
      // Trie par échéance la plus proche en premier ; les objectifs sans date passent à la fin.
      const sorted = [...(items ?? [])].sort((a: any, b: any) => {
        if (!a.target_date && !b.target_date) return 0
        if (!a.target_date) return 1
        if (!b.target_date) return -1
        return new Date(a.target_date).getTime() - new Date(b.target_date).getTime()
      })
      setGoals(sorted as any)
    } catch (err: any) {
      console.error('EpargneShell fetchData error:', err)
      if (err instanceof FreeSavingsError) { setGoals([]); setFreeError(err.message); return }
      setError('La collection "savings_goals" n\'existe pas encore dans PocketBase.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchData() }, [workspaceId])

  function openAdd() {
    setFName(''); setFTarget(''); setFCurrent(''); setFIcon('💰'); setFColor('#fff8e6'); setFTargetDate('')
    setEditItem(null); setShowModal(true)
  }

  function openEdit(g: Goal) {
    setFCurrent(g.current_amount ? String(g.current_amount) : '')
    setFName(g.name); setFTarget(g.target_amount > 0 ? String(g.target_amount) : ''); setFIcon(g.icon); setFColor(g.color ?? '#fff8e6')
    setFTargetDate(g.target_date ? g.target_date.slice(0, 10) : '')
    setEditItem(g); setShowModal(true)
  }

  async function saveGoal() {
    if (!fName.trim()) return
    const target = fTarget ? parseFloat(fTarget) : 0
    const current = fCurrent ? parseFloat(fCurrent) : 0
    if (!Number.isFinite(target) || target < 0 || !Number.isFinite(current) || current < 0) return
    // Une date de fin n'a de sens que par rapport à un objectif
    const targetDate = target > 0 && fTargetDate ? fTargetDate : null
    const pb = createClient()
    if (editItem) {
      await pb.collection('savings_goals').update(editItem.id, {
        name: fName.trim(), target_amount: target, icon: fIcon, color: fColor,
        target_date: targetDate,
        // Envoyé seulement s'il est corrigé, pour ne pas écraser un versement fait ailleurs
        ...(current !== editItem.current_amount ? { current_amount: current } : {}),
      })
    } else {
      await pb.collection('savings_goals').create({
        workspace_id: workspaceId, name: fName.trim(), target_amount: target,
        current_amount: current, icon: fIcon, color: fColor, target_date: targetDate, is_active: true,
      })
    }
    setShowModal(false); fetchData()
  }

  async function deleteGoal(id: string) {
    const pb = createClient()
    await pb.collection('savings_goals').update(id, { is_active: false })
    fetchData()
  }

  async function addContribution() {
    if (!contribFor || !contribAmount) return
    const amount = parseFloat(contribAmount)
    if (!(amount > 0) || (inEnvelope && !envelope)) return
    await depositToSavings(createClient(), { goalId: contribFor.id, envelopeId: inEnvelope ? envelope.id : null, amount })
    setContribFor(null); setContribAmount(''); fetchData()
    if (inEnvelope) refetchMonth()
  }

  const total = goals.reduce((s, g) => s + g.current_amount, 0)
  // Reste calculé objectif par objectif : l'épargne libre ou un objectif dépassé n'en comble pas un autre
  const withTarget = goals.filter(g => g.target_amount > 0)
  const totalRemaining = withTarget.reduce((s, g) => s + Math.max(0, g.target_amount - g.current_amount), 0)
  const data: Record<string, number> = {}
  goals.forEach(g => { data[g.name] = g.current_amount })

  return (
    <div className="min-h-screen bg-[var(--bg-app)] pb-24">
      <header className="sticky top-0 z-10 bg-[var(--header-blur-bg)] backdrop-blur-xl border-b border-[var(--border-default)] px-5 pt-14 pb-3">
        <div className="flex items-start justify-between">
          <h1 className="text-[28px] font-bold tracking-tight text-[var(--text-primary)] leading-tight">Épargne</h1>
          <div className="mt-1"><MonthPicker /></div>
        </div>
      </header>

      {loading ? (
        <div className="flex items-center justify-center pt-20"><Loader2 size={28} className="animate-spin text-[var(--text-secondary)]" /></div>
      ) : error ? (
        <div className="px-4 pt-10">
          <div className="bg-[var(--bg-surface)] rounded-[20px] px-4 py-8 text-center">
            <p className="text-[32px] mb-3">⚠️</p>
            <p className="text-[15px] font-medium text-[var(--text-primary)]">Collection manquante</p>
            <p className="text-[13px] text-[var(--text-secondary)] mt-1">{error}</p>
          </div>
        </div>
      ) : (
        <div className="px-4 pt-5 space-y-4">
          {freeError && (
            <p role="alert" className="rounded-[16px] bg-negative/15 text-negative px-4 py-3 text-[14px] font-medium">{freeError}</p>
          )}
          <div className="bg-[var(--bg-surface)] rounded-[20px] p-5">
            <div className="flex items-end justify-between mb-4">
              <div>
                <p className="text-[13px] text-[var(--text-secondary)] mb-1">Total épargné</p>
                <p className="text-[26px] font-bold text-[var(--text-primary)] tracking-tight">{fmt(total)}</p>
              </div>
              {withTarget.length > 0 && (
                <div className="text-right">
                  <p className="text-[13px] text-[var(--text-secondary)] mb-1">Reste à épargner</p>
                  <p className="text-[18px] font-bold text-cat-epargne tracking-tight">{fmt(totalRemaining)}</p>
                </div>
              )}
            </div>
            <DonutChart data={data} total={total} centerLabel="Total" />
            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] mt-4 pt-3">
              <p className="text-[13px] text-[var(--text-secondary)]">Enveloppe Épargne · {monthLabel}</p>
              <p className="text-[15px] font-semibold text-[var(--text-primary)]">{envelope ? fmt(envelope.budget ?? 0) : '…'}</p>
            </div>
          </div>

          <p className="text-[12px] font-semibold tracking-widest uppercase text-[var(--text-secondary)] px-1">Mes épargnes</p>

          {goals.length === 0 ? (
            <div className="bg-[var(--bg-surface)] rounded-[20px] px-4 py-10 text-center">
              <p className="text-[32px] mb-3">💰</p>
              <p className="text-[15px] font-medium text-[var(--text-primary)]">Aucune épargne</p>
              <p className="text-[13px] text-[var(--text-secondary)] mt-1">Appuie sur + pour en créer une, avec ou sans objectif</p>
            </div>
          ) : (
            <div className="space-y-3">
              {goals.map(g => {
                const hasTarget = g.target_amount > 0
                const pct = hasTarget ? Math.min(100, Math.round(g.current_amount / g.target_amount * 100)) : 0
                const overdue = hasTarget && g.target_date && pct < 100 && new Date(g.target_date) < new Date(new Date().toDateString())
                return (
                  <div key={g.id} className="bg-[var(--bg-surface)] rounded-[16px] p-4">
                    <div className="flex items-center gap-2 mb-3">
                      <button onClick={() => openEdit(g)} aria-label={`Modifier l'épargne ${g.name}`}
                        className="flex-1 min-w-0 flex items-center gap-3 text-left rounded-[12px] -m-1 p-1 active:bg-[var(--surface-highlight)] transition-colors">
                        <span className="w-11 h-11 rounded-full flex items-center justify-center text-xl flex-shrink-0" style={{ background: tileBg(g.color ?? 'var(--bg-surface-2)') }}>
                          {g.icon}
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="block text-[15px] font-semibold text-[var(--text-primary)] truncate">{g.name}</span>
                          <span className="block text-[12px] text-[var(--text-secondary)]">{hasTarget ? `Objectif : ${fmt(g.target_amount)} · Total épargné : ${fmt(g.current_amount)}` : 'Sans objectif'}</span>
                          {hasTarget && g.target_date && (
                            <span className={`block text-[12px] mt-0.5 ${overdue ? 'text-negative' : 'text-[var(--text-secondary)]'}`}>
                              {overdue ? 'Échéance dépassée · ' : 'Échéance : '}{fmtDate(g.target_date)}
                            </span>
                          )}
                        </span>
                      </button>
                      {/* Seule, l'épargne libre reflète l'enveloppe : la supprimer la ferait revenir aussitôt */}
                      {!(goals.length === 1 && g.id === freeSavingsId(workspaceId)) && (
                        <button onClick={() => run(`delete:${g.id}`, () => deleteGoal(g.id))} aria-label={`Supprimer l'épargne ${g.name}`}
                          className="w-7 h-7 rounded-full bg-[var(--bg-surface-2)] flex items-center justify-center flex-shrink-0">
                          <X size={11} color="var(--text-secondary)" />
                        </button>
                      )}
                    </div>
                    {hasTarget && (
                      <div className="h-1.5 bg-[var(--bg-surface-2)] rounded-full overflow-hidden mb-3">
                        <div className="h-full rounded-full bg-cat-epargne transition-all" style={{ width: `${pct}%` }} />
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      {hasTarget
                        ? <p className="text-[12px] text-[var(--text-secondary)]">{pct}% atteint</p>
                        : <p className="text-[18px] font-bold tracking-tight text-[var(--text-primary)]">{fmt(g.current_amount)}</p>}
                      <button onClick={() => { setContribFor(g); setContribAmount(''); setInEnvelope(true) }} aria-label={`Ajouter un versement à ${g.name}`}
                        className="w-8 h-8 rounded-full bg-cat-epargne flex items-center justify-center active:scale-95 transition-transform">
                        <Plus size={16} color="var(--on-positive)" />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {!error && (
        <button onClick={openAdd}
          className="fixed right-4 w-14 h-14 bg-[var(--bg-surface-3)] border border-[var(--border-default)] rounded-full flex items-center justify-center shadow-lg active:scale-95 transition-transform z-40"
          style={{ bottom: 'calc(env(safe-area-inset-bottom) + 92px)' }}>
          <Plus size={24} color="var(--text-primary)" />
        </button>
      )}

      {showModal && (
        <div className="fixed inset-0 bg-[var(--overlay)] z-[60] flex items-end justify-center"
          onClick={e => { if (e.target === e.currentTarget) setShowModal(false) }}>
          <div className="bg-[var(--bg-surface)] rounded-t-[24px] w-full max-w-lg p-5 pb-10">
            <div className="w-9 h-1 bg-[var(--bg-surface-3)] rounded-full mx-auto mb-5" />
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-[18px] font-bold text-[var(--text-primary)]">{editItem ? 'Modifier' : 'Nouvelle épargne'}</h2>
              <button onClick={() => setShowModal(false)} className="w-7 h-7 rounded-full bg-[var(--bg-surface-2)] flex items-center justify-center">
                <X size={14} color="var(--text-secondary)" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-[13px] text-[var(--text-secondary)] block mb-1.5">Nom</label>
                <input className="w-full h-11 border border-[var(--border-default)] rounded-[12px] px-3.5 text-[16px] bg-[var(--bg-surface-2)] text-[var(--text-primary)] outline-none focus:border-accent-text"
                  placeholder="Vacances, Fonds d'urgence…" value={fName} onChange={e => setFName(e.target.value)} autoFocus />
              </div>
              <div>
                <label className="text-[13px] text-[var(--text-secondary)] block mb-1.5">Objectif en € (optionnel)</label>
                <input type="number" step="0.01" min="0"
                  className="w-full h-11 border border-[var(--border-default)] rounded-[12px] px-3.5 text-[16px] bg-[var(--bg-surface-2)] text-[var(--text-primary)] outline-none focus:border-accent-text"
                  placeholder="Laisse vide pour épargner librement" value={fTarget} onChange={e => setFTarget(e.target.value)} />
              </div>
              <div>
                <label htmlFor="epargne-current" className="text-[13px] text-[var(--text-secondary)] block mb-1.5">Déjà épargné en € (optionnel)</label>
                <input id="epargne-current" type="number" step="0.01" min="0"
                  className="w-full h-11 border border-[var(--border-default)] rounded-[12px] px-3.5 text-[16px] bg-[var(--bg-surface-2)] text-[var(--text-primary)] outline-none focus:border-accent-text"
                  placeholder="0" value={fCurrent} onChange={e => setFCurrent(e.target.value)} />
                <p className="text-[12px] text-[var(--text-secondary)] mt-1.5">Ce montant ne change pas l&apos;enveloppe du mois. Pour un versement, utilise le + de l&apos;épargne.</p>
              </div>
              {parseFloat(fTarget) > 0 && <div>
                <label className="text-[13px] text-[var(--text-secondary)] block mb-1.5">Date de fin (optionnel)</label>
                <input type="date"
                  className="w-full h-11 border border-[var(--border-default)] rounded-[12px] px-3.5 text-[16px] bg-[var(--bg-surface-2)] text-[var(--text-primary)] outline-none focus:border-accent-text"
                  value={fTargetDate} onChange={e => setFTargetDate(e.target.value)} />
              </div>}
              <div>
                <label className="text-[13px] text-[var(--text-secondary)] block mb-1.5">Icône</label>
                <div className="flex flex-wrap gap-2">
                  {ICONS.map(icon => (
                    <button key={icon} onClick={() => setFIcon(icon)}
                      className={`w-9 h-9 rounded-[10px] flex items-center justify-center text-lg ${fIcon === icon ? 'ring-2 ring-accent-text' : ''}`}
                      style={{ background: tileBg(fColor) }}>{icon}</button>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-[13px] text-[var(--text-secondary)] block mb-1.5">Couleur</label>
                <div className="flex gap-2">
                  {COLORS.map(color => (
                    <button key={color} onClick={() => setFColor(color)}
                      className={`w-8 h-8 rounded-full ${fColor === color ? 'ring-2 ring-offset-2 ring-offset-[var(--bg-surface)] ring-accent-text' : ''}`}
                      style={{ background: tileBg(color) }} />
                  ))}
                </div>
              </div>
              <button onClick={() => run('save', saveGoal)} disabled={saving || !fName}
                className="w-full h-12 bg-accent text-accent-ink rounded-[14px] font-semibold text-[15px] flex items-center justify-center gap-2 mt-1 disabled:opacity-50 active:scale-[0.98] transition-all">
                {saving && <Loader2 size={16} className="animate-spin" />}
                {editItem ? 'Enregistrer' : 'Créer'}
              </button>
            </div>
          </div>
        </div>
      )}

      {contribFor && (
        <div className="fixed inset-0 bg-[var(--overlay)] z-[60] flex items-end justify-center"
          onClick={e => { if (e.target === e.currentTarget) setContribFor(null) }}>
          <div className="bg-[var(--bg-surface)] rounded-t-[24px] w-full max-w-lg p-5 pb-10">
            <div className="w-9 h-1 bg-[var(--bg-surface-3)] rounded-full mx-auto mb-5" />
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-[18px] font-bold text-[var(--text-primary)]">Ajouter à &quot;{contribFor.name}&quot;</h2>
              <button onClick={() => setContribFor(null)} className="w-7 h-7 rounded-full bg-[var(--bg-surface-2)] flex items-center justify-center">
                <X size={14} color="var(--text-secondary)" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-[13px] text-[var(--text-secondary)] block mb-1.5">Montant (€)</label>
                <input type="number" step="0.01" min="0"
                  className="w-full h-11 border border-[var(--border-default)] rounded-[12px] px-3.5 text-[16px] bg-[var(--bg-surface-2)] text-[var(--text-primary)] outline-none focus:border-accent-text"
                  placeholder="0" value={contribAmount} onChange={e => setContribAmount(e.target.value)} autoFocus />
              </div>
              <label className="flex items-start gap-3 py-1">
                <input type="checkbox" checked={inEnvelope} onChange={e => setInEnvelope(e.target.checked)} className="w-5 h-5 mt-0.5 flex-shrink-0 accent-[var(--cat-epargne)]" />
                <span>
                  <span className="block text-[15px] text-[var(--text-primary)]">Ajouter à l&apos;enveloppe Épargne</span>
                  <span className="block text-[12px] text-[var(--text-secondary)]">Déduit du budget de {monthLabel.toLowerCase()}. Décoche si l&apos;argent ne vient pas de ce mois.</span>
                </span>
              </label>
              <button onClick={() => run('save', addContribution)} disabled={saving || !contribAmount || (inEnvelope && !envelope)}
                className="w-full h-12 bg-cat-epargne text-on-positive rounded-[14px] font-semibold text-[15px] flex items-center justify-center gap-2 mt-1 disabled:opacity-50 active:scale-[0.98] transition-all">
                {saving && <Loader2 size={16} className="animate-spin" />}
                Ajouter
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
