import type PocketBase from 'pocketbase'
import { showToast } from '@/components/ui/Toast'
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
const freeSavingsId = (workspaceId: string) => versionId(workspaceId, 'epargne-libre')

const createFreeSavings = (pb: PocketBase, workspaceId: string, amount: number) =>
  pb.collection('savings_goals').create({
    id: freeSavingsId(workspaceId), workspace_id: workspaceId, name: 'Épargne libre', icon: '💰', color: '#e8faf0',
    target_amount: 0, current_amount: amount, target_date: null, is_active: true,
  })

// Épargnes actives. S'il n'y en a aucune alors que des enveloppes Épargne sont remplies, on
// crée l'épargne libre avec leur contenu, moins ce qui avait été versé sur des épargnes
// supprimées depuis. Une épargne libre supprimée n'est pas recréée ici.
export async function loadSavings(pb: PocketBase, workspaceId: string): Promise<any[]> {
  const all = await pb.collection('savings_goals').getFullList({
    filter: pb.filter('workspace_id={:w}', { w: workspaceId }), sort: '-created',
  })
  const active = all.filter(g => g.is_active)
  if (active.length > 0 || all.some(g => g.id === freeSavingsId(workspaceId))) return active

  const envelopes = await pb.collection('envelopes').getFullList({
    filter: pb.filter('slug="epargne" && month_id.workspace_id={:w}', { w: workspaceId }),
  })
  const sum = (list: any[], key: string) => list.reduce((s, r) => s + (Number(r[key]) || 0), 0)
  const amount = round2(sum(envelopes, 'budget') - sum(all, 'current_amount'))
  if (amount <= 0) return active
  try {
    return [await createFreeSavings(pb, workspaceId, amount)]
  } catch (err) {
    console.error('Création de l\'épargne libre en échec :', err)
    showToast("L'épargne libre n'a pas pu être créée. Vérifie que la migration « savings_target_optional » est installée dans PocketBase.")
    return active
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
