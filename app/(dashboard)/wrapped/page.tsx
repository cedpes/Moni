import { requireWorkspace } from '@/lib/pocketbase/session'
import WrappedShell from '@/components/features/wrapped/WrappedShell'

export default async function WrappedPage({ searchParams }: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const [{ workspaceId }, { year }] = await Promise.all([requireWorkspace(), searchParams])
  const asked = typeof year === 'string' && /^20\d{2}$/.test(year) ? Number(year) : null

  return <WrappedShell key={asked ?? 'default'} workspaceId={workspaceId} year={asked ?? new Date().getFullYear()} />
}
