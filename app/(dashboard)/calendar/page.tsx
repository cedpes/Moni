import { requireWorkspace } from '@/lib/pocketbase/session'
import CalendarShell from '@/components/features/calendar/CalendarShell'

export default async function CalendarPage() {
  const { workspaceId } = await requireWorkspace()

  return <CalendarShell workspaceId={workspaceId} />
}
