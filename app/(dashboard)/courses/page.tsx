import { requireWorkspace } from '@/lib/pocketbase/session'
import CoursesShell from '@/components/features/courses/CoursesShell'

export default async function CoursesPage() {
  const { user, workspaceId } = await requireWorkspace()

  return <CoursesShell workspaceId={workspaceId} userId={user.id} />
}
