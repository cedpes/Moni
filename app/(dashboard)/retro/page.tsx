import { requireWorkspace } from '@/lib/pocketbase/session'
import RetroShell from '@/components/features/retro/RetroShell'

export default async function RetroPage({ searchParams }: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const [{ workspaceId }, { year }] = await Promise.all([requireWorkspace(), searchParams])
  const asked = typeof year === 'string' && /^20\d{2}$/.test(year) ? Number(year) : null

  return <RetroShell key={asked ?? 'default'} workspaceId={workspaceId} year={asked ?? new Date().getFullYear()} />
}
