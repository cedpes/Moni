import type PocketBase from 'pocketbase'
import { getMonthKey } from '@/lib/utils'
import { versionId } from '@/lib/utils/fixedItemsVersioning'

// Versement sur une épargne. Avec `envelopeId`, il s'ajoute aussi à l'enveloppe Épargne du
// mois, donc il est déduit du budget. Les additions sont faites par PocketBase à partir des
// montants réels ; si la seconde échoue, la première est annulée.
export async function depositToSavings(pb: PocketBase, { goalId, envelopeId, amount }: {
  goalId: string; envelopeId: string | null; amount: number
}) {
  if (envelopeId) await pb.collection('envelopes').update(envelopeId, { 'budget+': amount })
  try {
    await pb.collection('savings_goals').update(goalId, { 'current_amount+': amount })
  } catch (err) {
    if (envelopeId) await pb.collection('envelopes').update(envelopeId, { 'budget-': amount }).catch(() => {})
    throw err
  }
}

// ─────────────────────────────────────────────────────────
// « Épargne libre » : reçoit l'argent de l'enveloppe Épargne quand aucune épargne n'existe,
// pour qu'il compte dans le total. C'est une épargne ordinaire (renommable, supprimable) ;
// son identifiant est fixe par workspace, elle ne peut donc pas être créée en double.
// ─────────────────────────────────────────────────────────
const round2 = (n: number) => Math.round(n * 100) / 100
export const freeSavingsId = (workspaceId: string) => versionId(workspaceId, 'epargne-libre')

// Refus de PocketBase, avec les champs en cause pour pouvoir corriger sans fouiller les journaux
export class FreeSavingsError extends Error {
  constructor(cause: unknown) {
    const fields = Object.keys((cause as { response?: { data?: object } })?.response?.data ?? {})
    super(fields.includes('target_amount')
      ? "PocketBase refuse une épargne sans objectif : installe la migration 1798300800_savings_target_optional.js, puis redémarre l'add-on PocketBase."
      : `L'épargne libre n'a pas pu être créée${fields.length ? ` (champ refusé : ${fields.join(', ')})` : ''}. Recharge la page pour réessayer.`)
  }
}

const createFreeSavings = (pb: PocketBase, workspaceId: string, amount: number) =>
  pb.collection('savings_goals').create({
    id: freeSavingsId(workspaceId), workspace_id: workspaceId, name: 'Épargne libre', icon: '💰', color: '#e8faf0',
    target_amount: 0, current_amount: amount, target_date: null, is_active: true,
  })

// Épargnes actives. S'il n'y en a aucune alors que des enveloppes Épargne sont remplies, on
// crée l'épargne libre avec leur contenu. Si des épargnes ont existé puis été supprimées, les
// mois passés étaient versés dessus : on ne reprend alors que le mois en cours et les suivants.
// Une épargne libre supprimée est remise : l'argent des enveloppes compte toujours dans le total.
export async function loadSavings(pb: PocketBase, workspaceId: string): Promise<any[]> {
  const all = await pb.collection('savings_goals').getFullList({
    filter: pb.filter('workspace_id={:w}', { w: workspaceId }), sort: '-created',
  })
  const active = all.filter(g => g.is_active)
  if (active.length > 0) return active

  const envelopes = await pb.collection('envelopes').getFullList({
    filter: pb.filter('slug="epargne" && month_id.workspace_id={:w} && month_id.month_key>={:m}', {
      w: workspaceId, m: all.length > 0 ? getMonthKey() : '',
    }),
  })
  const amount = round2(envelopes.reduce((s, e) => s + (Number(e.budget) || 0), 0))
  if (amount <= 0) return active
  try {
    return [all.some(g => g.id === freeSavingsId(workspaceId))
      ? await pb.collection('savings_goals').update(freeSavingsId(workspaceId), { is_active: true, current_amount: amount })
      : await createFreeSavings(pb, workspaceId, amount)]
  } catch (err) {
    // Créée au même moment par un autre écran : on la relit
    const existing = await pb.collection('savings_goals').getOne(freeSavingsId(workspaceId)).catch(() => null)
    if (existing?.is_active) return [existing]
    throw new FreeSavingsError(err)
  }
}

// Montant ajouté à l'enveloppe alors qu'aucune épargne n'est active
export async function creditFreeSavings(pb: PocketBase, workspaceId: string, amount: number) {
  try {
    // Supprimée auparavant : elle repart avec ce seul montant
    await pb.collection('savings_goals').update(freeSavingsId(workspaceId), { is_active: true, current_amount: amount })
  } catch (err) {
    if ((err as { status?: number })?.status !== 404) throw err
    await createFreeSavings(pb, workspaceId, amount)
  }
}
