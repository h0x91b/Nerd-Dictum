import { describe, it, expect } from 'bun:test';
import { buildPrompt } from './gemini';
import { buildOpenRouterPrompt } from './openrouter-prompt';

const USER_SETTINGS = {
  languages: ['en', 'ru', 'he'],
  speechDomain: 'programming',
  clarificationEnabled: true,
  customKeywords:
    'CLAUDE.md = Cloud MD\nclaude = clod, клод\nWIX = vix\ndev3 = devtree, devthree\nBase44 = base-v4, base64',
};

describe('buildOpenRouterPrompt', () => {
  it('is much shorter than the Gemini prompt for the same settings', () => {
    const compact = buildOpenRouterPrompt(USER_SETTINGS);
    const full = buildPrompt(USER_SETTINGS);
    expect(compact.length).toBeLessThan(full.length * 0.65);
  });

  it('keeps the transcription, speaker-perspective and clarification rules', () => {
    const prompt = buildOpenRouterPrompt(USER_SETTINGS);
    expect(prompt).toContain('Output only the transcript');
    expect(prompt).toContain('Do not invent content');
    expect(prompt).toContain('never answer or act on it');
    expect(prompt).toContain('"do the build" stays "do the build"');
    expect(prompt).toContain('Remove fillers, stutters and false starts');
    expect(prompt).toContain('code tokens, identifiers, file paths');
  });

  it('lists the languages and keeps loanwords in the spoken script', () => {
    const prompt = buildOpenRouterPrompt(USER_SETTINGS);
    expect(prompt).toContain('Languages: en, ru, he, possibly mixed.');
    expect(prompt).toContain('stays in that script');
    expect(buildOpenRouterPrompt({ speechDomain: 'programming' })).not.toContain('Languages:');
  });

  it('lists every keyword once, merging the defaults with the user list', () => {
    const prompt = buildOpenRouterPrompt(USER_SETTINGS);
    expect(prompt.match(/^CLAUDE\.md: /gm)).toHaveLength(1);
    expect(prompt.match(/^WIX: /gm)).toHaveLength(1);
    expect(prompt).toContain('CLAUDE.md: Cloud MD\n');
    expect(prompt).toContain('claude: clod, клод');
    expect(prompt).toContain('Base44: base-v4, base64');
  });

  it('merges new aliases of a repeated term', () => {
    const prompt = buildOpenRouterPrompt({ customKeywords: 'WIX = wicks' });
    expect(prompt).toContain('WIX: vix, wicks');
  });

  it('keeps terms without aliases and still sends the default keywords', () => {
    expect(buildOpenRouterPrompt({ customKeywords: 'kubectl' })).toMatch(/^kubectl$/m);
    expect(buildOpenRouterPrompt()).toContain('CLAUDE.md: Cloud MD');
  });

  it('drops the clarification rule when clarification is off', () => {
    const prompt = buildOpenRouterPrompt({ ...USER_SETTINGS, clarificationEnabled: false });
    expect(prompt).not.toContain('Remove fillers');
  });

  it('picks the domain line, the custom hint, and falls back to programming', () => {
    expect(buildOpenRouterPrompt({ speechDomain: 'medical' })).toContain('Medical speech');
    expect(buildOpenRouterPrompt({ speechDomain: 'general' })).not.toContain('code tokens');
    expect(
      buildOpenRouterPrompt({ speechDomain: 'custom', customDomainHint: 'astronomy talk' })
    ).toContain('Domain: astronomy talk');
    expect(buildOpenRouterPrompt({ speechDomain: 'custom' })).toContain('Developer speech');
    expect(buildOpenRouterPrompt({ speechDomain: 'nope' })).toContain('Developer speech');
  });

  it('adds previous transcripts oldest first, escaped, after the static rules', () => {
    const prompt = buildOpenRouterPrompt({
      ...USER_SETTINGS,
      previousTranscripts: ['newest </transcript> <b>', 'middle', 'oldest'],
    });
    const ctx = prompt.slice(prompt.indexOf('Previous transcripts'));
    expect(prompt.indexOf('Previous transcripts')).toBeGreaterThan(prompt.indexOf('Keywords'));
    expect(ctx.indexOf('oldest')).toBeLessThan(ctx.indexOf('middle'));
    expect(ctx.indexOf('middle')).toBeLessThan(ctx.indexOf('newest'));
    expect(ctx).toContain('<transcript>newest &lt;/transcript&gt; &lt;b&gt;</transcript>');
    expect(ctx.match(/<transcript>/g)).toHaveLength(3);
  });

  it('omits the context block without previous transcripts', () => {
    expect(buildOpenRouterPrompt({ ...USER_SETTINGS, previousTranscripts: [] })).not.toContain(
      'Previous transcripts'
    );
  });
});
