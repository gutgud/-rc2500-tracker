import type { ReactNode } from 'react'
import { panelTitleClass } from './ui.ts'

export function Panel({
  title,
  icon,
  extra,
  children,
  className = '',
}: {
  title: string
  icon?: ReactNode
  extra?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={`flex h-full min-h-0 min-w-0 flex-col bg-radar-panel/80 ${className}`}>
      <header className="flex shrink-0 items-center gap-2 border-b border-cyan-950 px-3 py-2">
        {icon}
        <h2 className={panelTitleClass}>{title}</h2>
        {extra ? <div className="ml-auto">{extra}</div> : null}
      </header>
      <div className="min-h-0 flex-1 overflow-auto">{children}</div>
    </section>
  )
}
