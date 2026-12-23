import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { BoundedCache } from './bounded-cache';
import { createCodeHighlighter } from './highlighter';
import { LANGUAGES } from './languages';
import { ENGINE_OPTIONS, MAX_CACHED_PATTERNS, createPostEngine, createPostShiki } from './shiki';

describe('createPostShiki', () => {
  const shiki = createPostShiki();

  it('loads every allowlisted language', () => {
    expect(shiki.getLoadedLanguages()).toEqual(expect.arrayContaining([...LANGUAGES]));
  });

  it('pins the regex target (the same patterns in workerd and in every browser)', () => {
    expect(ENGINE_OPTIONS).toEqual({ target: 'ES2018' });
  });

  it('loads the two GitHub themes only', () => {
    expect(shiki.getLoadedThemes().toSorted()).toEqual(['github-dark', 'github-light']);
  });

  // The highlighter relies on the merged tokenizer's caps and its fallback hook, which are not semver-stable API.
  it('pins every Shiki package to an exact version', () => {
    const manifest = JSON.parse(readFileSync(new URL('../../../../package.json', import.meta.url), 'utf8')) as Record<string, Record<string, string> | undefined>;
    const shikiVersions = Object.entries({ ...manifest['dependencies'], ...manifest['devDependencies'] }).filter(([name]) => name.startsWith('@shikijs/'));
    expect(shikiVersions.map(([name]) => name).toSorted()).toEqual(['@shikijs/core', '@shikijs/engine-javascript', '@shikijs/langs', '@shikijs/themes', '@shikijs/types']);
    expect(shikiVersions.filter(([, version]) => !/^\d+\.\d+\.\d+$/.test(version))).toEqual([]);
  });

  /** Each heredoc delimiter becomes an end pattern of its own. */
  const heredocs = (from: number, count: number): string => Array.from({ length: count }, (_, i) => `cat <<E${from + i}\na\nE${from + i}`).join('\n');

  it('compiles an end pattern per delimiter, and keeps no more patterns than its cache holds', () => {
    const cache = new BoundedCache<string, RegExp | Error>(300);
    const highlighter = createCodeHighlighter(createPostShiki(createPostEngine(cache)));
    const set = vi.spyOn(cache, 'set');
    expect(highlighter.highlight(heredocs(0, 100), 'shellscript')).toBeDefined();
    const before = set.mock.calls.length;
    expect(highlighter.highlight(heredocs(100, 100), 'shellscript')).toBeDefined();
    highlighter.highlight(heredocs(200, 100), 'shellscript');
    expect(set.mock.calls.length - before).toBeGreaterThanOrEqual(200);
    expect(cache.size).toBe(300);
  });

  it('uses a bounded cache by default, with room for every grammar', () => {
    const set = vi.spyOn(BoundedCache.prototype, 'set');
    createCodeHighlighter(createPostShiki()).highlight('echo 1', 'shellscript');
    const caches = new Set(set.mock.contexts);
    set.mockRestore();
    expect([...caches].map((cache) => (cache instanceof BoundedCache ? cache.max : undefined))).toEqual([MAX_CACHED_PATTERNS]);
    expect(MAX_CACHED_PATTERNS).toBe(2048);
  });
});
