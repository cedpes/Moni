import type PocketBase from 'pocketbase'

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
