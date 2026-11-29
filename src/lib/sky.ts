/** Project azimuth/elevation onto a compass sky plot. North is up, east is right. */
export function projectSky(
  azimuthDeg: number,
  elevationDeg: number,
  centerX: number,
  centerY: number,
  radius: number,
): { x: number; y: number } | null {
  if (elevationDeg < 0 || elevationDeg > 90) return null
  const radial = ((90 - elevationDeg) / 90) * radius
  const radians = (azimuthDeg * Math.PI) / 180
  return {
    x: centerX + radial * Math.sin(radians),
    y: centerY - radial * Math.cos(radians),
  }
}
