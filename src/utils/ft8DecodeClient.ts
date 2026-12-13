import type { Ft8DecodeResult } from './ft8Decoder.ts'
import type { Ft8WorkerRequest, Ft8WorkerResponse } from '../workers/ft8DecodeWorker.ts'

type Pending = {
  resolve: (value: Ft8DecodeResult[]) => void
  reject: (error: Error) => void
}

/** 主執行緒端：把 PCM 丟進 FT8 Web Worker 解碼。 */
export class Ft8DecodeClient {
  private worker: Worker | null = null
  private nextId = 1
  private pending = new Map<number, Pending>()

  private ensureWorker(): Worker {
    if (this.worker) return this.worker
    const worker = new Worker(new URL('../workers/ft8DecodeWorker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (event: MessageEvent<Ft8WorkerResponse>) => {
      const { requestId, results, error } = event.data
      const job = this.pending.get(requestId)
      if (!job) return
      this.pending.delete(requestId)
      if (error) job.reject(new Error(error))
      else job.resolve(results)
    }
    worker.onerror = (event) => {
      for (const [, job] of this.pending) job.reject(new Error(event.message || 'FT8 Worker 錯誤'))
      this.pending.clear()
    }
    this.worker = worker
    return worker
  }

  decode(samples: Float32Array, sampleRate: number, utc?: string): Promise<Ft8DecodeResult[]> {
    const worker = this.ensureWorker()
    const requestId = this.nextId
    this.nextId += 1
    const copy = samples.slice()
    const request: Ft8WorkerRequest = { requestId, samples: copy, sampleRate, utc, maxCandidates: 48 }
    return new Promise((resolve, reject) => {
      this.pending.set(requestId, { resolve, reject })
      worker.postMessage(request, [copy.buffer])
    })
  }

  terminate() {
    this.worker?.terminate()
    this.worker = null
    this.pending.clear()
  }
}
