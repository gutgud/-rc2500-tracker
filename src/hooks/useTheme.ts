import { useSyncExternalStore } from 'react'

export type ThemeName = 'dark' | 'light'

const STORAGE_KEY = 'rc2500-theme'

let theme: ThemeName = readStored()
const listeners = new Set<() => void>()

function readStored(): ThemeName {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

export function bootTheme(): ThemeName {
  theme = readStored()
  document.documentElement.dataset.theme = theme
  return theme
}

function emit(next: ThemeName) {
  theme = next
  document.documentElement.dataset.theme = next
  try {
    localStorage.setItem(STORAGE_KEY, next)
  } catch {
    // 私人瀏覽或儲存被拒時，這次工作階段仍套用主題。
  }
  for (const listener of listeners) listener()
}

export function useTheme() {
  const current = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => theme,
    () => 'dark' as const,
  )
  return {
    theme: current,
    toggle: () => emit(current === 'dark' ? 'light' : 'dark'),
  }
}

export function themeColor(token: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(token).trim()
  return value
}
