'use client'

import { useMonth } from '@/lib/context/MonthContext'
import { useMonthData } from '@/hooks/useMonthData'
import { useRouter } from 'next/navigation'
import { useState, useEffect, useCallback } from 'react'
import { createClient } from '@/lib/pocketbase/client'
import { useActions } from '@/hooks/useActions'
import { creditFreeSavings, loadSavings } from '@/lib/utils/savings'
import { fmt, tileBg } from '@/lib/utils'
import MonthPicker from '@/components/ui/MonthPicker'
import { Plus, X, Loader2, CalendarDays, ChevronRight } from 'lucide-react'

const ICONS = ['🏠','✨','💰','🛒','🎉','🍽️','⛽','🎵','📺','💊','🚗','👕','🎮','✈️','🏋️','📦']
const COLORS = ['#fff3e0','#f3f0ff','#e8faf0','#e8f4ff','#fef0f5','#fff8e6','#f0f7ff','#f5f5f7']
const ENV_COLORS: Record<string, string> = {
  charges:'#fff3e0', plaisir:'#f3f0ff', epargne:'#e8faf0', courses:'#e8f4ff',
}
const ENV_BORDER: Record<string, string> = {
  charges:'var(--cat-fixe)', plaisir:'var(--cat-variable)', epargne:'var(--cat-epargne)', courses:'var(--cat-courses)',
}

interface Props {
  workspaceId: string
  userId: string
  categories: any[]
}

export default function EnvelopesShell({ workspaceId, userId, categories }: Props) {
  const router = useRouter()
  const { monthKey, monthLabel } = useMonth()
  const { month, envelopes, transactions, loading, refetch } = useMonthData(monthKey, workspaceId)
  const [showAdd, setShowAdd] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const { saving, run } = useActions()
  const [fName, setFName] = useState('')
  const [fBudget, setFBudget] = useState('')
  const [fIcon, setFIcon] = useState('📦')
  const [fColor, setFColor] = useState('#f5f5f7')
  const [fDueDay, setFDueDay] = useState('')
  const [goals, setGoals] = useState<any[]>([])
  const [fGoalId, setFGoalId] = useState('') // épargne créditée par l'enveloppe Épargne, vide = aucune

  // Épargnes actives (page Épargne), avec ou sans objectif : ce qu'on ajoute à l'enveloppe
  // "Épargne" est versé sur celle choisie, et y reste d'un mois à l'autre.
  const fetchGoals = useCallback(async () => {
    const pb = createClient()
    try {
      setGoals(await loadSavings(pb, workspaceId))
    } catch {
      setGoals([])
    }
  }, [workspaceId])

  useEffect(() => { fetchGoals() }, [fetchGoals])

  function spentFor(slug: string) {
    return transactions.filter((t: any) => t.envelope_slug === slug).reduce((s: number, t: any) => s + t.amount, 0)
  }

  function openAdd() {
    setFName(''); setFBudget(''); setFIcon('📦'); setFColor('#f5f5f7'); setFDueDay('')
    setEditingId(null); setShowAdd(true)
  }

  function openEdit(env: any) {
    setFName(env.name); setFBudget(String(env.budget)); setFIcon(env.icon)
    setFColor(env.color ?? '#f5f5f7'); setFDueDay(env.due_day ? String(env.due_day) : '')
    // Proposée par défaut : l'objectif chiffré le plus récent, sinon l'épargne la plus récente
    setFGoalId((goals.find(g => g.target_amount > 0) ?? goals[0])?.id ?? '')
    setEditingId(env.id); setShowAdd(true)
  }

  const editingEnv = editingId ? envelopes.find((e: any) => e.id === editingId) : null
  const isEditingCourses = editingEnv?.slug === 'courses'
  const isEditingEpargne = editingEnv?.slug === 'epargne'

  async function saveEnvelope() {
    if (!fBudget || !month) return
    if (!isEditingCourses && !fName.trim()) return
    const pb = createClient()
    if (isEditingCourses) {
      // Le budget de l'enveloppe "Courses" est piloté par le budget mensuel prévisionnel
      // (réglage disponible aussi sur la page Courses) : on met à jour cette valeur,
      // l'enveloppe se resynchronise automatiquement au prochain chargement.
      await pb.collection('months').update(month.id, { courses_budget: parseFloat(fBudget) })
    } else if (editingId) {
      const newBudget = parseFloat(fBudget)
      // Montants relus en base : l'écran peut être en retard, et l'objectif serait crédité deux fois
      const [savedEnv, goal] = await Promise.all([
        isEditingEpargne ? pb.collection('envelopes').getOne(editingId) : null,
        isEditingEpargne && fGoalId ? pb.collection('savings_goals').getOne(fGoalId) : null,
      ])
      await pb.collection('envelopes').update(editingId, {
        name: fName.trim(), budget: newBudget,
        icon: fIcon, color: fColor, due_day: fDueDay ? parseInt(fDueDay) : null,
      })
      if (savedEnv && goal) {
        // Seule la différence par rapport au montant précédemment déclaré ce mois-ci
        // est ajoutée à l'objectif, pour ne pas compter deux fois en cas de modification.
        const delta = newBudget - (savedEnv.budget ?? 0)
        if (delta !== 0) {
          await pb.collection('savings_goals').update(goal.id, {
            current_amount: Math.max(0, (goal.current_amount ?? 0) + delta),
          })
          await fetchGoals()
        }
      } else if (savedEnv && goals.length === 0) {
        // Aucune épargne : l'ajout va dans l'épargne libre, pour compter dans le total épargné
        const delta = newBudget - (savedEnv.budget ?? 0)
        if (delta > 0) await creditFreeSavings(pb, workspaceId, delta)
        await fetchGoals()
      }
    } else {
      await pb.collection('envelopes').create({
        month_id: month.id, slug: fName.trim().toLowerCase().replace(/\s+/g, '-') + '-' + Date.now(),
        name: fName.trim(), budget: parseFloat(fBudget), icon: fIcon, color: fColor,
        due_day: fDueDay ? parseInt(fDueDay) : null, is_system: false, position: envelopes.length,
      })
    }
    setShowAdd(false); refetch()
  }

  async function deleteEnvelope(id: string) {
    const pb = createClient()
    await pb.collection('envelopes').delete(id)
    refetch()
  }

  const goalLabel = (g: any) => `${g.name} : ${fmt(g.current_amount ?? 0)}${g.target_amount > 0 ? ` / ${fmt(g.target_amount)}` : ''}`
  const income = month?.income ?? 0
  const totalSpent = transactions.reduce((s: number, t: any) => s + t.amount, 0)
  const totalBudget = envelopes.reduce((s: number, e: any) => s + e.budget, 0)
  const reste = totalBudget - totalSpent

  return (
    <div className="min-h-screen bg-[var(--bg-app)] pb-24">
      <header className="sticky top-0 z-10 bg-[var(--header-blur-bg)] backdrop-blur-xl border-b border-[var(--border-default)] px-5 pt-14 pb-3">
        <div className="flex items-start justify-between">
          <h1 className="text-[28px] font-bold tracking-tight text-[var(--text-primary)] leading-tight">Dépenses variables</h1>
          <div className="flex items-center gap-2 mt-1">
            <button onClick={() => router.push('/calendar')} className="w-8 h-8 rounded-full bg-[var(--bg-surface)] border border-[var(--border-default)] flex items-center justify-center">
              <CalendarDays size={15} color="var(--text-secondary)" />
            </button>
            <MonthPicker />
            <button onClick={openAdd} className="w-8 h-8 rounded-full bg-accent flex items-center justify-center active:scale-95 transition-transform">
              <Plus size={16} color="var(--accent-ink)" />
            </button>
          </div>
        </div>
      </header>

      {loading ? (
        <div className="flex items-center justify-center pt-20"><Loader2 size={28} className="animate-spin text-[var(--text-secondary)]" /></div>
      ) : (
        <div className="px-4 pt-5 space-y-4">
          {/* Reste dans les enveloppes */}
          <div className="bg-[var(--bg-surface)] rounded-[20px] p-6 flex flex-col items-center">
            <p className="text-[13px] text-[var(--text-secondary)] mb-4">Reste dans les enveloppes</p>
            <div className="relative w-[140px] h-[140px]">
              <svg width="140" height="140" viewBox="0 0 140 140">
                <circle cx="70" cy="70" r="60" fill="none" stroke="var(--bg-surface-2)" strokeWidth="10" />
                <circle cx="70" cy="70" r="60" fill="none" stroke="var(--accent-text)" strokeWidth="10"
                  strokeDasharray={(2 * Math.PI * 60).toFixed(1)}
                  strokeDashoffset={(totalBudget > 0 ? (2 * Math.PI * 60) * (1 - Math.max(0, Math.min(1, reste / totalBudget))) : 2 * Math.PI * 60).toFixed(1)}
                  strokeLinecap="round" transform="rotate(-90 70 70)" />
              </svg>
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="text-[22px] font-bold tracking-tight text-[var(--text-primary)]">{fmt(reste)}</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {[
              { label: 'Revenus', value: fmt(income) },
              { label: 'Budgeté', value: fmt(totalBudget) },
              { label: 'Dépensé', value: fmt(totalSpent) },
            ].map(({ label, value }) => (
              <div key={label} className="bg-[var(--bg-surface)] rounded-[14px] py-3 text-center">
                <p className="text-[11px] text-[var(--text-secondary)] mb-1">{label}</p>
                <p className="text-[14px] font-bold text-[var(--text-primary)] tracking-tight">{value}</p>
              </div>
            ))}
          </div>

          <p className="text-[12px] font-semibold tracking-widest uppercase text-[var(--text-secondary)] px-1 pt-1">Les enveloppes</p>

          <div className="space-y-2.5">
            {envelopes.map((env: any) => {
              const spent = spentFor(env.slug)
              const isPlaisir = env.slug === 'plaisir'
              const isCharges = env.slug === 'charges'
              const isCourses = env.slug === 'courses'
              const isEpargne = env.slug === 'epargne'

              const epargne = envelopes.find((e: any) => e.slug === 'epargne')?.budget ?? 0
              const courses = envelopes.find((e: any) => e.slug === 'courses')?.budget ?? 0
              const charges = envelopes.find((e: any) => e.slug === 'charges')?.budget ?? 0
              const plaisirAuto = income - charges - epargne - courses
              const displayBudget = isPlaisir ? Math.max(0, plaisirAuto) : env.budget
              const remain = displayBudget - spent
              const borderColor = ENV_BORDER[env.slug] ?? 'var(--bg-surface-3)'
              const editable = !isPlaisir && !isCharges
              const navTo = isCourses ? '/courses' : isEpargne ? '/epargne' : null

              return (
                <div key={env.id} className="w-full bg-[var(--bg-surface)] rounded-[16px] border flex items-stretch" style={{ borderColor }}>
                  <button
                    onClick={() => { if (editable) openEdit(env); else if (navTo) router.push(navTo) }}
                    disabled={!editable && !navTo}
                    aria-label={editable ? `Modifier l'enveloppe ${env.name}` : navTo ? `Ouvrir ${env.name}` : undefined}
                    className="flex-1 min-w-0 flex items-center gap-3 p-4 text-left rounded-l-[16px] active:bg-[var(--surface-highlight)] transition-colors disabled:cursor-default">
                    <span className="w-11 h-11 rounded-full flex items-center justify-center text-xl flex-shrink-0"
                      style={{ background: tileBg(env.color ?? ENV_COLORS[env.slug] ?? 'var(--bg-surface-2)') }}>{env.icon}</span>
                    <span className="flex-1 min-w-0">
                      <span className="flex items-center gap-2">
                        <span className="text-[15px] font-semibold text-[var(--text-primary)]">{env.name}</span>
                        {(isCharges || isPlaisir) && <span className="text-[10px] font-medium bg-[var(--bg-surface-2)] text-[var(--text-secondary)] px-1.5 py-0.5 rounded-full">Auto</span>}
                      </span>
                      <span className="block text-[13px] text-cat-revenus mt-1">• Montant : {fmt(displayBudget)}</span>
                      <span className={`block text-[13px] mt-0.5 ${remain < 0 ? 'text-negative' : 'text-[var(--text-secondary)]'}`}>• Restant : {fmt(remain)}</span>
                      {isEpargne && (
                        <span className="block text-[12px] text-positive mt-0.5">
                          {goals.length > 0
                            ? goals.map(g => <span key={g.id} className="block truncate">{g.icon} {goalLabel(g)}</span>)
                            : 'Ce que tu y mets va dans ton épargne libre'}
                        </span>
                      )}
                    </span>
                    {navTo && !editable && <ChevronRight size={16} color="var(--text-secondary)" aria-hidden="true" />}
                  </button>
                  {(navTo && editable) || (editable && !env.is_system) ? (
                    <div className="flex flex-col items-center justify-center gap-2 pr-3 flex-shrink-0">
                      {navTo && editable && (
                        <button onClick={() => router.push(navTo)} aria-label={`Ouvrir la page ${env.name}`}
                          className="w-8 h-8 rounded-full bg-[var(--bg-surface-2)] flex items-center justify-center">
                          <ChevronRight size={16} color="var(--text-secondary)" />
                        </button>
                      )}
                      {editable && !env.is_system && (
                        <button onClick={() => run(`delete:${env.id}`, () => deleteEnvelope(env.id))} aria-label={`Supprimer l'enveloppe ${env.name}`}
                          className="w-7 h-7 rounded-full bg-[var(--bg-surface-2)] flex items-center justify-center">
                          <X size={11} color="var(--text-secondary)" />
                        </button>
                      )}
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>

          {envelopes.length === 0 && (
            <div className="bg-[var(--bg-surface)] rounded-[20px] px-4 py-10 text-center">
              <p className="text-[32px] mb-3">📦</p>
              <p className="text-[15px] font-medium text-[var(--text-primary)]">Aucune enveloppe</p>
              <p className="text-[13px] text-[var(--text-secondary)] mt-1">Appuie sur + pour en créer une</p>
            </div>
          )}
        </div>
      )}

      {showAdd && (
        <div className="fixed inset-0 bg-[var(--overlay)] z-[60] flex items-end justify-center"
          onClick={e => { if (e.target === e.currentTarget) setShowAdd(false) }}>
          <div className="bg-[var(--bg-surface)] rounded-t-[24px] w-full max-w-lg p-5 pb-10">
            <div className="w-9 h-1 bg-[var(--bg-surface-3)] rounded-full mx-auto mb-5" />
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-[18px] font-bold text-[var(--text-primary)]">{isEditingCourses ? 'Budget Courses' : editingId ? 'Modifier' : 'Nouvelle enveloppe'}</h2>
              <button onClick={() => setShowAdd(false)} className="w-7 h-7 rounded-full bg-[var(--bg-surface-2)] flex items-center justify-center"><X size={14} color="var(--text-secondary)" /></button>
            </div>
            <div className="space-y-3">
              {isEditingCourses ? (
                <div>
                  <label className="text-[13px] text-[var(--text-secondary)] block mb-1.5">Budget prévisionnel du mois (€)</label>
                  <input type="number" step="0.01" min="0"
                    className="w-full h-11 border border-[var(--border-default)] rounded-[12px] px-3.5 text-[16px] bg-[var(--bg-surface-2)] text-[var(--text-primary)] outline-none focus:border-accent-text"
                    placeholder="0" value={fBudget} onChange={e => setFBudget(e.target.value)} autoFocus />
                  <p className="text-[12px] text-[var(--text-secondary)] mt-2">Ce montant est le même que celui réglable depuis la page Courses (⚙). Le restant continue de baisser avec les passages ajoutés.</p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[13px] text-[var(--text-secondary)] block mb-1.5">Nom</label>
                      <input className="w-full h-11 border border-[var(--border-default)] rounded-[12px] px-3.5 text-[16px] bg-[var(--bg-surface-2)] text-[var(--text-primary)] outline-none focus:border-accent-text"
                        placeholder="Loyer, Netflix…" value={fName} onChange={e => setFName(e.target.value)} autoFocus />
                    </div>
                    <div>
                      <label className="text-[13px] text-[var(--text-secondary)] block mb-1.5">Budget (€)</label>
                      <input type="number" step="0.01" min="0"
                        className="w-full h-11 border border-[var(--border-default)] rounded-[12px] px-3.5 text-[16px] bg-[var(--bg-surface-2)] text-[var(--text-primary)] outline-none focus:border-accent-text"
                        placeholder="0" value={fBudget} onChange={e => setFBudget(e.target.value)} />
                    </div>
                  </div>
                  {isEditingEpargne && (
                    goals.length > 0 ? (
                      <div>
                        <label htmlFor="envelope-goal" className="text-[13px] text-[var(--text-secondary)] block mb-1.5">Verser la différence sur</label>
                        <select id="envelope-goal" className="w-full h-11 border border-[var(--border-default)] rounded-[12px] px-3.5 text-[16px] bg-[var(--bg-surface-2)] text-[var(--text-primary)] outline-none appearance-none focus:border-accent-text"
                          value={fGoalId} onChange={e => setFGoalId(e.target.value)}>
                          {goals.map(g => <option key={g.id} value={g.id}>{g.icon} {goalLabel(g)}</option>)}
                          <option value="">Aucune épargne (enveloppe seule)</option>
                        </select>
                        <p className="text-[12px] text-[var(--text-secondary)] mt-1.5">Si tu augmentes l&apos;enveloppe, l&apos;écart s&apos;ajoute à cette épargne. Si tu la baisses, il en est retiré.</p>
                      </div>
                    ) : (
                      <p className="text-[12px] text-[var(--text-secondary)] -mt-1">Ce montant s&apos;ajoutera à ton « Épargne libre », dans l&apos;onglet Épargne.</p>
                    )
                  )}
                  <div>
                    <label className="text-[13px] text-[var(--text-secondary)] block mb-1.5">Jour d&apos;échéance (optionnel)</label>
                    <input type="number" min="1" max="31"
                      className="w-full h-11 border border-[var(--border-default)] rounded-[12px] px-3.5 text-[16px] bg-[var(--bg-surface-2)] text-[var(--text-primary)] outline-none focus:border-accent-text"
                      placeholder="Ex : 5 pour le 5 du mois" value={fDueDay} onChange={e => setFDueDay(e.target.value)} />
                  </div>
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
                </>
              )}
              <button onClick={() => run('save', saveEnvelope)} disabled={saving || !fBudget || (!isEditingCourses && !fName)}
                className="w-full h-12 bg-accent text-accent-ink rounded-[14px] font-semibold text-[15px] flex items-center justify-center gap-2 mt-2 disabled:opacity-50 active:scale-[0.98] transition-all">
                {saving && <Loader2 size={16} className="animate-spin" />}
                {isEditingCourses ? 'Enregistrer' : editingId ? 'Enregistrer' : 'Créer'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
