/** 關閉瀏覽器內建 AEC／NS／AGC，保留 USB Audio CODEC 原始訊號（MDN MediaTrackConstraints）。 */

export function rawAudioTrackConstraints(deviceId?: string): MediaTrackConstraints {
  return {
    deviceId: deviceId ? { exact: deviceId } : undefined,
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
    channelCount: 1,
  }
}

export function rawAudioMediaConstraints(deviceId?: string): MediaStreamConstraints {
  return {
    audio: rawAudioTrackConstraints(deviceId),
    video: false,
  }
}

/** 開啟串流後再強制套用一次，避免瀏覽器忽略初始約束。 */
export async function enforceRawAudioTracks(stream: MediaStream): Promise<void> {
  const constraints: MediaTrackConstraints = {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
    channelCount: 1,
  }
  await Promise.all(
    stream.getAudioTracks().map(async (track) => {
      try {
        await track.applyConstraints(constraints)
      } catch {
        // 部分瀏覽器會拒絕 channelCount 等約束
      }
    }),
  )
}

/** 時間域 PCM → dBFS（約 -80…0）。 */
export function pcmLevelDbFs(samples: ArrayLike<number>): number {
  const n = samples.length
  if (n <= 0) return -80
  let sum = 0
  for (let i = 0; i < n; i += 1) {
    const v = samples[i] ?? 0
    sum += v * v
  }
  const rms = Math.sqrt(sum / n)
  if (rms <= 1e-8) return -80
  return Math.max(-80, Math.min(0, 20 * Math.log10(rms)))
}
