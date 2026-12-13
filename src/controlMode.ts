export type ControlMode = 'rotator' | 'simulator' | 'manual' | 'phone' | 'ic705' | 'ft8'

export const CONTROL_MODE_OPTIONS: { id: ControlMode; label: string }[] = [
  { id: 'rotator', label: '雲台 (RC2500)' },
  { id: 'simulator', label: '模擬器' },
  { id: 'manual', label: '手動 (WT9011DCL)' },
  { id: 'phone', label: '手機感測器 (羅盤/陀螺儀)' },
  { id: 'ic705', label: 'IC-705 操作' },
  { id: 'ft8', label: 'FT8 收發' },
]
