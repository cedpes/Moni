import { requireWorkspace } from '@/lib/pocketbase/session'
import BudgetShell from '@/components/features/budget/BudgetShell'

export default async function BudgetPage() {
  const { user, workspaceId } = await requireWorkspace()

  return <BudgetShell workspaceId={workspaceId} userId={user.id} displayName={(user.display_name as string) ?? null} />
}
