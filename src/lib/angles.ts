/** Wrap a degree value into the half-open range [0, 360). */
export function normalizeAzimuth(deg: number): number {
  const wrapped = deg % 360
  return wrapped < 0 ? wrapped + 360 : wrapped
}

/** Shortest signed turn from `fromDeg` to `toDeg`, in (-180, 180]. */
export function azimuthDelta(fromDeg: number, toDeg: number): number {
  let delta = normalizeAzimuth(toDeg) - normalizeAzimuth(fromDeg)
  if (delta > 180) delta -= 360
  if (delta <= -180) delta += 360
  return delta
}
