import PocketBase from 'pocketbase'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'

// Session + workspace des pages du tableau de bord. La vérification du jeton et la
// lecture du workspace partent en parallèle : un seul aller-retour vers PocketBase.
export async function requireWorkspace() {
  const cookieStore = await cookies()
  const pb = new PocketBase(process.env.NEXT_PUBLIC_POCKETBASE_URL!)
  pb.autoCancellation(false)
  pb.authStore.loadFromCookie(cookieStore.getAll().map(c => `${c.name}=${c.value}`).join('; '))

  const userId = pb.authStore.record?.id
  if (!pb.authStore.isValid || !userId) redirect('/login')

  const [authOk, memberships] = await Promise.all([
    pb.collection('users').authRefresh().then(() => true, () => false),
    pb.collection('workspace_members').getFullList({ filter: pb.filter('user_id={:p0}', { p0: userId }) })
      .then(list => ({ list }), (error: unknown) => ({ error })),
  ])
  const user = pb.authStore.record
  if (!authOk || !user || user.id !== userId) redirect('/login')
  if ('error' in memberships) throw memberships.error

  const workspaceId: string | null = memberships.list[0]?.workspace_id ?? null
  if (!workspaceId) redirect('/login')

  return { pb, user, workspaceId }
}
