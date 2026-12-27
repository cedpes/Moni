import { Loader2 } from 'lucide-react'

// Affiché dès le tap dans la navigation, pendant que le serveur prépare la page.
export default function Loading() {
  return (
    <div role="status" aria-label="Chargement" className="min-h-screen bg-[var(--bg-app)] flex justify-center pt-40">
      <Loader2 size={28} className="animate-spin text-[var(--text-secondary)]" />
    </div>
  )
}
