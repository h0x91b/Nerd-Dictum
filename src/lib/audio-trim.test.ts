import { describe, it, expect } from 'bun:test';
import { trimSilence, TRIM_LEAD_PAD_MS, TRIM_TRAIL_PAD_MS } from './audio-trim';

const RATE = 16000;
const ms = (n: number) => Math.round((RATE * n) / 1000);

/** silence(leadMs) + 0.3-amplitude tone(voiceMs) + silence(trailMs) */
function clip(leadMs: number, voiceMs: number, trailMs: number, noise = 0): Float32Array {
  const out = new Float32Array(ms(leadMs) + ms(voiceMs) + ms(trailMs));
  for (let i = 0; i < out.length; i++) out[i] = noise * (i % 2 ? 1 : -1);
  for (let i = 0; i < ms(voiceMs); i++) {
    out[ms(leadMs) + i] = 0.3 * Math.sin((2 * Math.PI * 220 * i) / RATE);
  }
  return out;
}

describe('trimSilence', () => {
  it('cuts the 2.5 s silence-detection tail and the lead-in, keeping the pads', () => {
    const input = clip(800, 3000, 2500);
    const out = trimSilence(input, RATE);
    const expected = ms(TRIM_LEAD_PAD_MS) + ms(3000) + ms(TRIM_TRAIL_PAD_MS);
    expect(Math.abs(out.length - expected)).toBeLessThanOrEqual(ms(20));
    expect(out.length).toBeLessThan(input.length - ms(2500));
  });

  it('keeps every voiced sample', () => {
    const input = clip(800, 3000, 2500);
    const out = trimSilence(input, RATE);
    const energy = (a: Float32Array) => a.reduce((s, x) => s + x * x, 0);
    expect(energy(out)).toBeCloseTo(energy(input), 6);
  });

  it('treats a noise floor below the threshold as silence', () => {
    const out = trimSilence(clip(1000, 2000, 2500, 0.004), RATE);
    expect(out.length).toBeLessThan(ms(3000));
  });

  it('returns the input unchanged when nothing rises above the threshold', () => {
    const quiet = clip(500, 0, 500, 0.002);
    expect(trimSilence(quiet, RATE)).toBe(quiet);
    const empty = new Float32Array(0);
    expect(trimSilence(empty, RATE)).toBe(empty);
  });

  it('returns the input unchanged when speech fills the whole clip', () => {
    const full = clip(0, 2000, 0);
    expect(trimSilence(full, RATE)).toBe(full);
  });

  it('clamps the pads at the clip edges', () => {
    const input = clip(100, 1000, 100);
    expect(trimSilence(input, RATE)).toBe(input);
  });
});
