/**
 * Leading/trailing silence trimming for the WAV sent to OpenRouter.
 *
 * Audio-capable chat models bill audio by duration (~21 tokens/s on
 * GPT-6.3 Astra, the same for 8 kHz, 16 kHz or MP3), and every recording
 * ends with the 2.5 s of silence that silence detection waits for. Cutting
 * it saves ~6% of each request without touching the speech itself.
 */

export interface TrimSilenceOptions {
  /** RMS level below which a frame counts as silence. */
  threshold?: number;
  /** Analysis frame length. */
  frameMs?: number;
  /** Audio kept before the first voiced frame. */
  leadPadMs?: number;
  /** Audio kept after the last voiced frame (soft word endings). */
  trailPadMs?: number;
}

/** Same RMS threshold the recorder uses to decide a frame is silent. */
export const TRIM_SILENCE_THRESHOLD = 0.01;
export const TRIM_FRAME_MS = 20;
export const TRIM_LEAD_PAD_MS = 300;
export const TRIM_TRAIL_PAD_MS = 400;

/**
 * Returns `samples` without leading/trailing silence, keeping a pad on each
 * side. If no frame rises above the threshold the input is returned
 * unchanged: a quiet microphone must never turn into an empty upload.
 */
export function trimSilence(
  samples: Float32Array,
  sampleRate: number,
  options: TrimSilenceOptions = {}
): Float32Array {
  const threshold = options.threshold ?? TRIM_SILENCE_THRESHOLD;
  const frameLen = Math.max(1, Math.round((sampleRate * (options.frameMs ?? TRIM_FRAME_MS)) / 1000));
  const leadPad = Math.round((sampleRate * (options.leadPadMs ?? TRIM_LEAD_PAD_MS)) / 1000);
  const trailPad = Math.round((sampleRate * (options.trailPadMs ?? TRIM_TRAIL_PAD_MS)) / 1000);

  let firstVoiced = -1;
  let lastVoicedEnd = -1;
  for (let start = 0; start < samples.length; start += frameLen) {
    const end = Math.min(start + frameLen, samples.length);
    let sum = 0;
    for (let i = start; i < end; i++) sum += samples[i] * samples[i];
    if (Math.sqrt(sum / (end - start)) >= threshold) {
      if (firstVoiced < 0) firstVoiced = start;
      lastVoicedEnd = end;
    }
  }

  if (firstVoiced < 0) return samples;

  const from = Math.max(0, firstVoiced - leadPad);
  const to = Math.min(samples.length, lastVoicedEnd + trailPad);
  if (from === 0 && to === samples.length) return samples;
  return samples.subarray(from, to);
}
