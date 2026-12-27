import { requireWorkspace } from '@/lib/pocketbase/session'
import EpargneShell from '@/components/features/epargne/EpargneShell'

export default async function EpargnePage() {
  const { workspaceId } = await requireWorkspace()

  return <EpargneShell workspaceId={workspaceId} />
}
