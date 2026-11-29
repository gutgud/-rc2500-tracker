import {
  degreesLat,
  degreesLong,
  degreesToRadians,
  ecfToLookAngles,
  eciToEcf,
  eciToGeodetic,
  gstime,
  invjday,
  propagate,
  radiansToDegrees,
  twoline2satrec,
  type GeodeticLocation,
  type SatRec,
} from './satelliteApi.ts'
import { normalizeAzimuth } from './angles.ts'
import type { LookSample, ObserverSite } from '../types/tracking.ts'

export function satrecFromTle(line1: string, line2: string): SatRec {
  return twoline2satrec(line1, line2)
}

export function epochOf(satrec: SatRec): Date {
  return invjday(satrec.jdsatepoch)
}

function observerGeodetic(observer: ObserverSite): GeodeticLocation {
  return {
    latitude: degreesToRadians(observer.latitudeDeg),
    longitude: degreesToRadians(observer.longitudeDeg),
    height: observer.altitudeM / 1000,
  }
}

interface Propagated {
  gmst: number
  eci: { x: number; y: number; z: number }
  ecf: { x: number; y: number; z: number }
}

function propagateEcf(satrec: SatRec, when: Date): Propagated | null {
  const pv = propagate(satrec, when)
  if (!pv || satrec.error !== 0) return null
  const gmst = gstime(when)
  return { gmst, eci: pv.position, ecf: eciToEcf(pv.position, gmst) }
}

/**
 * Azimuth is degrees clockwise from true north. Elevation is degrees above
 * the geometric horizon. Both match the GS-232B command frame.
 */
export function computeLook(satrec: SatRec, observer: ObserverSite, when: Date): LookSample | null {
  const propagated = propagateEcf(satrec, when)
  if (!propagated) return null
  const look = ecfToLookAngles(observerGeodetic(observer), propagated.ecf)
  const geo = eciToGeodetic(propagated.eci, propagated.gmst)
  const elevationDeg = radiansToDegrees(look.elevation)
  return {
    time: when,
    azimuthDeg: normalizeAzimuth(radiansToDegrees(look.azimuth)),
    elevationDeg,
    rangeKm: look.rangeSat,
    latitudeDeg: degreesLat(geo.latitude),
    longitudeDeg: degreesLong(geo.longitude),
    altitudeKm: geo.height,
    visible: elevationDeg >= 0,
  }
}

export function elevationDegAt(satrec: SatRec, observer: ObserverSite, when: Date): number | null {
  const propagated = propagateEcf(satrec, when)
  if (!propagated) return null
  const look = ecfToLookAngles(observerGeodetic(observer), propagated.ecf)
  return radiansToDegrees(look.elevation)
}
