import { describe, it, expect, mock, beforeEach, afterAll } from 'bun:test';
import fs from 'fs';
import os from 'os';
import path from 'path';

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'nd-stats-'));
const logged: string[] = [];

mock.module('electron', () => ({ app: { getPath: () => userData } }));
mock.module('electron-log', () => ({
  default: { info: (...args: unknown[]) => logged.push(args.map(String).join(' ')) },
}));

const { recordTranscription, resetStats, getStats, loadStats } = await import('./stats');

const today = () => new Date().toISOString().split('T')[0];

describe('recordTranscription cost tracking', () => {
  beforeEach(() => {
    resetStats();
    logged.length = 0;
  });

  afterAll(() => {
    fs.rmSync(userData, { recursive: true, force: true });
  });

  it('adds the OpenRouter cost to the total and to today', () => {
    recordTranscription('one two', 1000, { model: 'openai/gpt-6.3-astra', costUsd: 0.005 });
    recordTranscription('three', 1000, { model: 'openai/gpt-6.3-astra', costUsd: 0.0025 });

    const stats = getStats();
    expect(stats.totalCostUsd).toBeCloseTo(0.0075, 10);
    expect(stats.dailyStats.find((d) => d.date === today())?.costUsd).toBeCloseTo(0.0075, 10);
    expect(stats.totalWords).toBe(3);
  });

  it('leaves spend unchanged for unpriced (Gemini) requests', () => {
    recordTranscription('hello', 1000, { model: 'gemini-3.1-flash-lite' });
    recordTranscription('hello', 1000);

    expect(getStats().totalCostUsd).toBe(0);
    expect(getStats().totalTranscriptions).toBe(2);
  });

  it('logs one [Cost] line per request with cost, tokens and generation id', () => {
    recordTranscription('hi', 500, {
      model: 'openai/gpt-6.3-astra',
      costUsd: 0.005256,
      promptTokens: 527,
      completionTokens: 26,
      generationId: 'gen-1',
    });

    expect(logged).toContain('[Cost] openai/gpt-6.3-astra: $0.005256 (527 in / 26 out tokens) gen-1');
  });

  it('marks a computed (direct OpenAI) cost and adds it to the spend', () => {
    recordTranscription('hi', 500, {
      model: 'openai:gpt-6.3-astra',
      costUsd: 0.00514,
      costEstimated: true,
      promptTokens: 438,
      completionTokens: 41,
      cachedTokens: 100,
      reasoningTokens: 12,
      generationId: 'resp_1',
    });

    expect(logged).toContain(
      '[Cost] openai:gpt-6.3-astra: $0.005140 (computed) (438 in / 41 out tokens; 100 cached, 12 reasoning) resp_1'
    );
    expect(getStats().totalCostUsd).toBeCloseTo(0.00514, 10);
  });

  it('persists the spend and reads old stats files without it', () => {
    recordTranscription('hi', 500, { model: 'openai/gpt-6.3-astra', costUsd: 0.01 });
    loadStats();
    expect(getStats().totalCostUsd).toBeCloseTo(0.01, 10);

    const legacy = { totalTranscriptions: 5, totalWords: 9, totalCharacters: 40, totalRecordingTimeMs: 1, firstUseDate: '', lastUseDate: '', dailyStats: [] };
    fs.writeFileSync(path.join(userData, 'stats.json'), JSON.stringify(legacy));
    loadStats();
    expect(getStats().totalCostUsd).toBe(0);
    recordTranscription('hi', 500, { model: 'openai/gpt-6.3-astra', costUsd: 0.002 });
    expect(getStats().totalCostUsd).toBeCloseTo(0.002, 10);
  });
});
