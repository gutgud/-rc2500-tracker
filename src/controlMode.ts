export type ControlMode = 'rotator' | 'simulator' | 'manual'

export const CONTROL_MODE_OPTIONS: { id: ControlMode; label: string }[] = [
  { id: 'rotator', label: '雲台 (RC2500)' },
  { id: 'simulator', label: '模擬器' },
  { id: 'manual', label: '手動 (WT9011DCL)' },
]
