'use client'

import PocketBase from 'pocketbase'

let pb: PocketBase | null = null

export function createClient() {
  if (pb) return pb

  pb = new PocketBase(process.env.NEXT_PUBLIC_POCKETBASE_URL!)

  // Par défaut le SDK annule une requête dès qu'une autre part sur la même collection, même
  // avec un filtre différent : deux composants qui chargent en même temps s'annulaient l'un
  // l'autre et l'écran gardait les anciens montants. Les écrans ignorent eux-mêmes les
  // réponses dépassées.
  pb.autoCancellation(false)

  // Garde le cookie `pb_auth` synchronisé à chaque changement d'auth (login/logout/refresh)
  // pour que le client SSR (lib/pocketbase/session.ts) puisse lire la session.
  pb.authStore.onChange(() => {
    document.cookie = pb!.authStore.exportToCookie({
      httpOnly: false,
      secure: window.location.protocol === 'https:',
      sameSite: 'Lax',
    })
  })

  return pb
}

// Déconnexion : vide la session PocketBase (le cookie `pb_auth` est expiré par onChange
// ci-dessus) et oublie les données locales liées au compte. Le thème est conservé.
export function logout() {
  const client = createClient()
  client.authStore.clear()
  try { localStorage.removeItem('pocketbase_auth') } catch {}
}
