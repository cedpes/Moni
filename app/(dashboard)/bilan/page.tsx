import { requireWorkspace } from '@/lib/pocketbase/session'
import BilanShell from '@/components/features/bilan/BilanShell'

export default async function BilanPage() {
  const { user, workspaceId } = await requireWorkspace()

  return <BilanShell workspaceId={workspaceId} userId={user.id} />
}
