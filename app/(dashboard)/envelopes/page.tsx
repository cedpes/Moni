import { requireWorkspace } from '@/lib/pocketbase/session'
import EnvelopesShell from '@/components/features/envelopes/EnvelopesShell'

export default async function EnvelopesPage() {
  const { pb, user, workspaceId } = await requireWorkspace()

  const categories = await pb.collection('categories').getFullList({
    filter: pb.filter('workspace_id={:p0}', { p0: workspaceId }),
    sort: 'name',
  })

  return <EnvelopesShell workspaceId={workspaceId} userId={user.id} categories={categories ?? []} />
}
