import Link from 'next/link'
import { ChevronRight } from 'lucide-react'

export default function WrappedCard({ year }: { year: number }) {
  return (
    <Link href={`/wrapped?year=${year}`}
      className="flex items-center gap-3 rounded-[var(--radius-card)] p-4 bg-[#3b3fb6] text-white active:scale-[0.98] transition-transform">
      <span aria-hidden="true" className="text-[28px]">🎁</span>
      <span className="flex-1 min-w-0">
        <span className="block font-display text-[18px] font-bold">Ton année {year}</span>
        <span className="block text-[13px]">Ton Wrapped est prêt</span>
      </span>
      <ChevronRight size={20} aria-hidden="true" />
    </Link>
  )
}
