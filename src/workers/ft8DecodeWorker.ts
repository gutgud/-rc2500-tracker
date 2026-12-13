/// <reference lib="webworker" />
import { decodeFt8PcmSync, type Ft8DecodeResult } from '../utils/ft8Decoder.ts'

export type Ft8WorkerRequest = {
  requestId: number
  samples: Float32Array
  sampleRate: number
  utc?: string
  maxCandidates?: number
}

export type Ft8WorkerResponse = {
  requestId: number
  results: Ft8DecodeResult[]
  error?: string
}

self.onmessage = (event: MessageEvent<Ft8WorkerRequest>) => {
  const { requestId, samples, sampleRate, utc, maxCandidates } = event.data
  try {
    const results = decodeFt8PcmSync(samples, sampleRate, { utc, maxCandidates })
    const response: Ft8WorkerResponse = { requestId, results }
    self.postMessage(response)
  } catch (error) {
    const response: Ft8WorkerResponse = {
      requestId,
      results: [],
      error: error instanceof Error ? error.message : '解碼失敗',
    }
    self.postMessage(response)
  }
}
