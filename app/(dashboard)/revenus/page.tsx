import { requireWorkspace } from '@/lib/pocketbase/session'
import RevenusShell from '@/components/features/revenus/RevenusShell'

export default async function RevenusPage() {
  const { user, workspaceId } = await requireWorkspace()

  return <RevenusShell workspaceId={workspaceId} userId={user.id} />
}
