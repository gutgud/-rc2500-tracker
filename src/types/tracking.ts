export interface ObserverSite {
  latitudeDeg: number
  longitudeDeg: number
  altitudeM: number
}

export type SatelliteSource = 'celestrak' | 'manual' | 'sample'

export interface Satellite {
  noradId: string
  name: string
  line1: string
  line2: string
  source: SatelliteSource
}

/** Live look angles in the GS-232B frame: azimuth clockwise from true north. */
export interface LookSample {
  time: Date
  azimuthDeg: number
  elevationDeg: number
  rangeKm: number
  latitudeDeg: number
  longitudeDeg: number
  altitudeKm: number
  visible: boolean
}

export interface PassPrediction {
  aos: Date | null
  los: Date | null
  maxElevationDeg: number
  maxElevationTime: Date
  aosAzimuthDeg: number | null
  losAzimuthDeg: number | null
  maxAzimuthDeg: number
}
