'use client'

import { useEffect, useState } from 'react'

const TOAST_EVENT = 'moni:toast'

export function showToast(message: string) {
  window.dispatchEvent(new CustomEvent(TOAST_EVENT, { detail: message }))
}

export default function Toast() {
  const [toast, setToast] = useState<{ message: string } | null>(null)

  useEffect(() => {
    const onToast = (e: Event) => setToast({ message: (e as CustomEvent<string>).detail })
    window.addEventListener(TOAST_EVENT, onToast)
    return () => window.removeEventListener(TOAST_EVENT, onToast)
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 5000)
    return () => clearTimeout(timer)
  }, [toast])

  if (!toast) return null
  return (
    <div role="alert" onClick={() => setToast(null)}
      className="fixed left-4 right-4 z-[80] mx-auto max-w-md rounded-[16px] bg-negative text-on-negative px-4 py-3 text-[14px] font-semibold shadow-lg"
      style={{ top: 'calc(env(safe-area-inset-top) + 12px)' }}>
      {toast.message}
    </div>
  )
}
