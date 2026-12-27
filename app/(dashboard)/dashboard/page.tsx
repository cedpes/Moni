import { requireWorkspace } from '@/lib/pocketbase/session'
import DashboardClient from '@/components/features/dashboard/DashboardClient'

export default async function DashboardPage() {
  const { user, workspaceId } = await requireWorkspace()

  return (
    <DashboardClient
      workspaceId={workspaceId}
      userId={user.id}
      displayName={(user.display_name as string) ?? null}
    />
  )
}
