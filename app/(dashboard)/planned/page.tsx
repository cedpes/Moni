import { requireWorkspace } from '@/lib/pocketbase/session'
import PlannedShell from '@/components/features/planned/PlannedShell'

export default async function PlannedPage() {
  const { pb, user, workspaceId } = await requireWorkspace()

  const categories = await pb.collection('categories').getFullList({
    filter: pb.filter('workspace_id={:p0}', { p0: workspaceId }),
    sort: 'name',
  })

  return <PlannedShell workspaceId={workspaceId} userId={user.id} categories={categories ?? []} />
}
