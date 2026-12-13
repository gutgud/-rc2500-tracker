/// <reference lib="webworker" />
import { decodeFt8PcmSync, dedupeFt8DecodesByMessage, type Ft8DecodeResult } from '../utils/ft8Decoder.ts'

export type Ft8WorkerRequest = {
  requestId: number
  samples: Float32Array
  sampleRate: number
  utc?: string
  maxCandidates?: number
  padBeforeS?: number
}

export type Ft8WorkerResponse = {
  requestId: number
  results: Ft8DecodeResult[]
  candidates: number
  inputRate: number
  rawSamples: number
  resampled12kSamples: number
  topScore: number
  rms: number
  error?: string
}

self.onmessage = (event: MessageEvent<Ft8WorkerRequest>) => {
  const { requestId, samples, sampleRate, utc, maxCandidates, padBeforeS } = event.data
  try {
    const bundle = decodeFt8PcmSync(samples, sampleRate, { utc, maxCandidates, padBeforeS })
    // 回傳前再保險去重：同週期相同 Message 只留最高 snr
    const results = dedupeFt8DecodesByMessage(bundle.results)
    const response: Ft8WorkerResponse = {
      requestId,
      results,
      candidates: bundle.candidates,
      inputRate: bundle.inputRate,
      rawSamples: bundle.rawSamples,
      resampled12kSamples: bundle.resampled12kSamples,
      topScore: bundle.topScore,
      rms: bundle.rms,
    }
    self.postMessage(response)
  } catch (error) {
    const response: Ft8WorkerResponse = {
      requestId,
      results: [],
      candidates: 0,
      inputRate: sampleRate,
      rawSamples: samples.length,
      resampled12kSamples: 0,
      topScore: 0,
      rms: 0,
      error: error instanceof Error ? error.message : '解碼失敗',
    }
    self.postMessage(response)
  }
}
