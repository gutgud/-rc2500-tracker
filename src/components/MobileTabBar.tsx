import { Crosshair, Radar, Satellite } from 'lucide-react'
import type { ReactNode } from 'react'

export type MobileTab = 'list' | 'sky' | 'control'

const tabs: { id: MobileTab; label: string; icon: ReactNode }[] = [
  { id: 'list', label: '衛星', icon: <Satellite size={18} /> },
  { id: 'sky', label: '雷達', icon: <Radar size={18} /> },
  { id: 'control', label: '控制', icon: <Crosshair size={18} /> },
]

export function MobileTabBar({ tab, onChange }: { tab: MobileTab; onChange: (tab: MobileTab) => void }) {
  return (
    <nav
      className="z-30 flex shrink-0 gap-1 border-t border-radar-line bg-radar-panel px-1 pb-[env(safe-area-inset-bottom)] md:hidden"
      aria-label="主要畫面"
      data-testid="mobile-tabs"
    >
      {tabs.map((item) => {
        const active = tab === item.id
        return (
          <button
            key={item.id}
            type="button"
            className={`flex min-h-11 flex-1 flex-col items-center justify-center gap-0.5 rounded-md py-1.5 text-[10px] tracking-wide ${active ? 'bg-radar-on font-semibold text-radar-on-ink' : 'text-radar-dim'}`}
            aria-current={active ? 'page' : undefined}
            onClick={() => onChange(item.id)}
          >
            {item.icon}
            {item.label}
          </button>
        )
      })}
    </nav>
  )
}
