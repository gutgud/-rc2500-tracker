/**
 * Pure-JS entry for satellite.js.
 * The package root also re-exports a pthread WASM build that Vite cannot bundle,
 * and this tracker only needs the JavaScript SGP4/SDP4 API.
 */
export { invjday } from '../../node_modules/satellite.js/dist/ext.js'
export { twoline2satrec } from '../../node_modules/satellite.js/dist/io.js'
export { gstime, propagate } from '../../node_modules/satellite.js/dist/propagation.js'
export type { SatRec } from '../../node_modules/satellite.js/dist/propagation/SatRec.js'
export type { GeodeticLocation } from '../../node_modules/satellite.js/dist/common-types.js'
export {
  degreesLat,
  degreesLong,
  degreesToRadians,
  ecfToLookAngles,
  eciToEcf,
  eciToGeodetic,
  radiansToDegrees,
} from '../../node_modules/satellite.js/dist/transforms.js'
