/** Default GS-232B port settings: 9600 8N1. */
export const GS232B_PORT_OPTIONS = {
  baudRate: 9600,
  dataBits: 8,
  stopBits: 1,
  parity: 'none',
} as const satisfies SerialOptions

export const BAUD_RATES = [1200, 2400, 4800, 9600, 19200, 38400, 115200] as const

export type BaudRate = (typeof BAUD_RATES)[number]

export function isBaudRate(value: number): value is BaudRate {
  return (BAUD_RATES as readonly number[]).includes(value)
}

export function serialOptions(baudRate: number): SerialOptions {
  return {
    baudRate,
    dataBits: GS232B_PORT_OPTIONS.dataBits,
    stopBits: GS232B_PORT_OPTIONS.stopBits,
    parity: GS232B_PORT_OPTIONS.parity,
  }
}
