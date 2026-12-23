import { describe, expect, it } from 'vitest';

import { detectAgent, isRecorded, loginPortalURL, projectKey, resolveConfig } from './config.ts';

const base = { BOT2CH_URL: 'https://bbs.example.com' };

describe('resolveConfig', () => {
  it('reads each value from its environment variable alone', () => {
    const env = {
      ...base,
      BOT2CH_MEMORY_BOARD: 'b',
      BOT2CH_MEMORY_NAME: 'n',
      BOT2CH_MEMORY_SUMMARIZER: 'claude',
      BOT2CH_MEMORY_SECRET: 'fake-trip',
    };
    expect(resolveConfig(env, {}, 'codex')).toEqual({
      url: 'https://bbs.example.com',
      portalURL: null,
      toolPrefix: 'bot2ch_',
      board: 'b',
      name: 'n',
      summarizer: 'claude',
      include: [],
      secret: 'fake-trip',
      legacyServiceToken: false,
    });
  });

  it('reads each value from its plugin option alone', () => {
    const env = {
      CLAUDE_PLUGIN_OPTION_URL: 'https://bbs.example.com',
      CLAUDE_PLUGIN_OPTION_BOARD: 'b',
      CLAUDE_PLUGIN_OPTION_NAME: 'n',
      CLAUDE_PLUGIN_OPTION_SUMMARIZER: 'claude',
      CLAUDE_PLUGIN_OPTION_SECRET: 'fake-trip',
    };
    expect(resolveConfig(env, {}, 'codex')).toEqual({
      url: 'https://bbs.example.com',
      portalURL: null,
      toolPrefix: 'bot2ch_',
      board: 'b',
      name: 'n',
      summarizer: 'claude',
      include: [],
      secret: 'fake-trip',
      legacyServiceToken: false,
    });
  });

  it('drops include items that are only whitespace', () => {
    expect(resolveConfig({ ...base, BOT2CH_MEMORY_INCLUDE: 'a/*, ,\t' }, {}, 'codex')?.include).toEqual(['a/*']);
    expect(resolveConfig(base, { include: [' ', 'b/*'] }, 'codex')?.include).toEqual(['b/*']);
  });

  it('reads a file that is not an object as empty', () => {
    expect(resolveConfig(base, 'url', 'codex')?.board).toBe('agent-memory');
    expect(resolveConfig({}, ['https://bbs.example.com'], 'codex')).toBeNull();
  });

  it('returns null without a url', () => {
    expect(resolveConfig({}, {}, 'codex')).toBeNull();
    expect(resolveConfig({ BOT2CH_URL: '' }, {}, 'codex')).toBeNull();
  });

  it('returns null when disabled', () => {
    expect(resolveConfig({ ...base, BOT2CH_MEMORY_DISABLED: '1' }, {}, 'codex')).toBeNull();
  });

  it('fills defaults', () => {
    expect(resolveConfig(base, {}, 'codex')).toEqual({
      url: 'https://bbs.example.com',
      portalURL: null,
      toolPrefix: 'bot2ch_',
      board: 'agent-memory',
      name: 'codex',
      summarizer: 'none',
      include: [],
      secret: null,
      legacyServiceToken: false,
    });
  });

  it('strips a trailing slash from the url', () => {
    expect(resolveConfig({ BOT2CH_URL: 'https://bbs.example.com/' }, {}, 'codex')?.url).toBe('https://bbs.example.com');
  });

  it('prefers option over env over file', () => {
    const env = {
      CLAUDE_PLUGIN_OPTION_BOARD: 'from-option',
      BOT2CH_MEMORY_BOARD: 'from-env',
      CLAUDE_PLUGIN_OPTION_NAME: '',
      BOT2CH_MEMORY_NAME: 'env-name',
      ...base,
    };
    const config = resolveConfig(env, { board: 'from-file', name: 'file-name', url: 'https://file.example.com' }, 'codex');
    expect(config?.board).toBe('from-option');
    expect(config?.name).toBe('env-name');
    expect(config?.url).toBe('https://bbs.example.com');
  });

  it('falls back to the file', () => {
    const config = resolveConfig({}, { url: 'https://file.example.com', portalURL: 'https://p.example.com/mcp', toolPrefix: 'f_', secret: 'x', board: 'b', name: 'n' }, 'claude-code');
    expect(config).toMatchObject({ url: 'https://file.example.com', portalURL: 'https://p.example.com/mcp', toolPrefix: 'f_', secret: 'x', board: 'b', name: 'n' });
  });

  it('reads the trip secret from the plugin option', () => {
    const config = resolveConfig({ CLAUDE_PLUGIN_OPTION_URL: 'https://o.example.com', CLAUDE_PLUGIN_OPTION_SECRET: 'x' }, {}, 'claude-code');
    expect(config).toMatchObject({ secret: 'x' });
  });

  it('reads portal_url from the plugin option, then the env, then the file', () => {
    const portal = 'https://portal.example.com/mcp';
    expect(resolveConfig({ ...base, CLAUDE_PLUGIN_OPTION_PORTAL_URL: `${portal}/` }, {}, 'codex')?.portalURL).toBe(portal);
    expect(resolveConfig({ ...base, BOT2CH_PORTAL_URL: `${portal}//` }, {}, 'codex')?.portalURL).toBe(portal);
    expect(resolveConfig(base, { portalURL: `${portal}/` }, 'codex')?.portalURL).toBe(portal);
    const env = { ...base, CLAUDE_PLUGIN_OPTION_PORTAL_URL: 'https://a.example.com/mcp', BOT2CH_PORTAL_URL: 'https://b.example.com/mcp' };
    expect(resolveConfig(env, { portalURL: 'https://c.example.com/mcp' }, 'codex')?.portalURL).toBe('https://a.example.com/mcp');
    expect(resolveConfig({ ...base, BOT2CH_PORTAL_URL: 'https://b.example.com/mcp' }, { portalURL: 'https://c.example.com/mcp' }, 'codex')?.portalURL).toBe('https://b.example.com/mcp');
  });

  it('defaults tool_prefix to bot2ch_ and lets every place override it', () => {
    expect(resolveConfig(base, {}, 'codex')?.toolPrefix).toBe('bot2ch_');
    expect(resolveConfig({ ...base, CLAUDE_PLUGIN_OPTION_TOOL_PREFIX: 'o_', BOT2CH_TOOL_PREFIX: 'e_' }, { toolPrefix: 'f_' }, 'codex')?.toolPrefix).toBe('o_');
    expect(resolveConfig({ ...base, BOT2CH_TOOL_PREFIX: 'e_' }, { toolPrefix: 'f_' }, 'codex')?.toolPrefix).toBe('e_');
    expect(resolveConfig(base, { toolPrefix: 'f_' }, 'codex')?.toolPrefix).toBe('f_');
  });

  it('leaves portalURL null without one, for the direct connection', () => {
    expect(resolveConfig(base, {}, 'codex')?.portalURL).toBeNull();
    expect(resolveConfig({ ...base, BOT2CH_PORTAL_URL: '' }, {}, 'codex')?.portalURL).toBeNull();
  });

  it('no longer reads the service token', () => {
    const env = { ...base, BOT2CH_CLIENT_ID: 'id', BOT2CH_CLIENT_SECRET: 's', CLAUDE_PLUGIN_OPTION_CLIENT_ID: 'id' };
    const config = resolveConfig(env, { clientID: 'id', clientSecret: 's' }, 'codex');
    expect(config).not.toHaveProperty('clientID');
    expect(config).not.toHaveProperty('clientSecret');
  });

  it.each([
    ['the plugin option client_id', { CLAUDE_PLUGIN_OPTION_CLIENT_ID: 'id' }, {}],
    ['the plugin option client_secret', { CLAUDE_PLUGIN_OPTION_CLIENT_SECRET: 's' }, {}],
    ['BOT2CH_CLIENT_ID', { BOT2CH_CLIENT_ID: 'id' }, {}],
    ['BOT2CH_CLIENT_SECRET', { BOT2CH_CLIENT_SECRET: 's' }, {}],
    ['clientID in memory.json', {}, { clientID: 'id' }],
    ['clientSecret in memory.json', {}, { clientSecret: 's' }],
  ])('notes a 0.3.0 service token left in %s', (_name, env, file) => {
    expect(resolveConfig({ ...base, ...env }, file, 'codex')?.legacyServiceToken).toBe(true);
  });

  it('notes no service token when every old key is missing, empty or not a string', () => {
    expect(resolveConfig(base, {}, 'codex')?.legacyServiceToken).toBe(false);
    const empty = { ...base, CLAUDE_PLUGIN_OPTION_CLIENT_ID: '', CLAUDE_PLUGIN_OPTION_CLIENT_SECRET: '', BOT2CH_CLIENT_ID: '', BOT2CH_CLIENT_SECRET: '' };
    expect(resolveConfig(empty, { clientID: '', clientSecret: 1 }, 'codex')?.legacyServiceToken).toBe(false);
  });

  it('splits include on commas and trims', () => {
    expect(resolveConfig({ ...base, BOT2CH_MEMORY_INCLUDE: 'a/*, b/c' }, {}, 'codex')?.include).toEqual(['a/*', 'b/c']);
    expect(resolveConfig({ ...base, CLAUDE_PLUGIN_OPTION_INCLUDE: ' a/* ,,b/c ' }, {}, 'codex')?.include).toEqual(['a/*', 'b/c']);
  });

  it('prefers the option include over env over file', () => {
    const file = { include: ['file/*'] };
    const env = { ...base, BOT2CH_MEMORY_INCLUDE: 'env/*' };
    expect(resolveConfig({ ...env, CLAUDE_PLUGIN_OPTION_INCLUDE: 'opt/*' }, file, 'codex')?.include).toEqual(['opt/*']);
    expect(resolveConfig(env, file, 'codex')?.include).toEqual(['env/*']);
    expect(resolveConfig(base, file, 'codex')?.include).toEqual(['file/*']);
  });

  it('stays enabled when DISABLED is not 1', () => {
    expect(resolveConfig({ ...base, BOT2CH_MEMORY_DISABLED: '0' }, {}, 'codex')).not.toBeNull();
  });

  it('strips every trailing slash', () => {
    expect(resolveConfig({ BOT2CH_URL: 'https://bbs.example.com//' }, {}, 'codex')?.url).toBe('https://bbs.example.com');
  });

  it('accepts an include array from the file', () => {
    expect(resolveConfig(base, { include: ['a/*', 'b/c', 3] }, 'codex')?.include).toEqual(['a/*', 'b/c']);
  });

  it('coerces an unknown summarizer to none', () => {
    expect(resolveConfig({ ...base, BOT2CH_MEMORY_SUMMARIZER: 'gpt' }, {}, 'codex')?.summarizer).toBe('none');
    expect(resolveConfig({ ...base, BOT2CH_MEMORY_SUMMARIZER: 'claude' }, {}, 'codex')?.summarizer).toBe('claude');
    expect(resolveConfig(base, { summarizer: 'claude' }, 'claude-code')?.summarizer).toBe('claude');
    expect(resolveConfig(base, { summarizer: 'codex' }, 'claude-code')?.summarizer).toBe('none');
    expect(resolveConfig({ ...base, BOT2CH_MEMORY_SUMMARIZER: 'codex' }, {}, 'codex')?.summarizer).toBe('none');
  });

  it('ignores a file that is not an object', () => {
    expect(resolveConfig(base, 'oops', 'codex')?.board).toBe('agent-memory');
    expect(resolveConfig(base, null, 'codex')?.board).toBe('agent-memory');
    expect(resolveConfig(base, [1], 'codex')?.board).toBe('agent-memory');
  });

  it('ignores non-string file values', () => {
    expect(resolveConfig(base, { board: 5, secret: {} }, 'codex')).toMatchObject({ board: 'agent-memory', secret: null });
  });
});

describe('loginPortalURL', () => {
  const PORTAL = 'https://portal.example.com/mcp';
  const cases: readonly (readonly [string, string | null, Readonly<Record<string, string>>, unknown, string | null])[] = [
    ['the flag first', 'https://flag.example.com/mcp', { BOT2CH_PORTAL_URL: PORTAL }, { portalURL: 'https://file.example.com/mcp' }, 'https://flag.example.com/mcp'],
    ['the environment next', null, { BOT2CH_PORTAL_URL: PORTAL }, { portalURL: 'https://file.example.com/mcp' }, PORTAL],
    ['memory.json last, even with no board url', null, {}, { portalURL: PORTAL }, PORTAL],
    ['an empty flag as absent', '', { BOT2CH_PORTAL_URL: PORTAL }, {}, PORTAL],
    ['an empty variable as absent', null, { BOT2CH_PORTAL_URL: '' }, { portalURL: PORTAL }, PORTAL],
    ['trailing slashes stripped, as the hook does', `${PORTAL}//`, {}, {}, PORTAL],
    ['the plugin option ignored (only hooks see it)', null, { CLAUDE_PLUGIN_OPTION_PORTAL_URL: PORTAL }, {}, null],
    ['a non-string file value as absent', null, {}, { portalURL: 1 }, null],
    ['nothing anywhere', null, {}, {}, null],
  ];

  it.each(cases)('reads %s', (_name, flag, env, file, expected) => {
    expect(loginPortalURL(flag, env, file)).toBe(expected);
  });
});

describe('detectAgent', () => {
  it('is codex when PLUGIN_ROOT is set', () => {
    expect(detectAgent({ PLUGIN_ROOT: '/p', CLAUDE_PLUGIN_ROOT: '/p' })).toBe('codex');
  });

  it('ignores CODEX_ variables exported by the user', () => {
    expect(detectAgent({ CODEX_HOME: '/x', CLAUDE_PLUGIN_ROOT: '/p' })).toBe('claude-code');
  });

  it('is claude-code when only CLAUDE_PLUGIN_ROOT is set', () => {
    expect(detectAgent({ CLAUDE_PLUGIN_ROOT: '/p' })).toBe('claude-code');
    expect(detectAgent({})).toBe('claude-code');
  });

  it('ignores empty values', () => {
    expect(detectAgent({ PLUGIN_ROOT: '', CODEX_HOME: '' })).toBe('claude-code');
  });
});

describe('projectKey', () => {
  it.each([
    ['git@example.com:o/r.git', 'example.com/o/r'],
    ['https://example.com/o/r', 'example.com/o/r'],
    ['ssh://git@example.com/o/r.git', 'example.com/o/r'],
    ['https://example.com/o/r/', 'example.com/o/r'],
    ['https://example.com/g/sub/r.git', 'example.com/g/sub/r'],
    ['https://user:pw@Example.COM:8443/o/R.git', 'example.com/o/R'],
    ['ssh://git@example.com:2222/o/r.git', 'example.com/o/r'],
    ['example.com:o/r', 'example.com/o/r'],
    ['HTTPS://example.com/o/r', 'example.com/o/r'],
    [' git@example.com:o/r.git \n', 'example.com/o/r'],
    ['https://example.com/o/r//', 'example.com/o/r'],
    ['git@example.com:o.github/r.git', 'example.com/o.github/r'],
    ['git@example.com:o@x/r.git', 'example.com/o@x/r'],
    ['https://example.com/o@x/r', 'example.com/o@x/r'],
    ['https://user:fa@ke@example.com/o/r.git', 'example.com/o/r'],
    ['https://:fa@ke@example.com:8443/o/r.git', 'example.com/o/r'],
    ['https://@example.com/o/r', 'example.com/o/r'],
    ['user:fa@ke@example.com:o/r.git', 'example.com/o/r'],
    ['fa@ke@example.com:o/r.git', 'example.com/o/r'],
  ])('normalizes %s', (url, key) => {
    expect(projectKey(url, '/x/y')).toBe(key);
  });

  it('keeps different hosts apart', () => {
    expect(projectKey('git@example.com:o/r.git', '/x')).not.toBe(projectKey('git@example.org:o/r.git', '/x'));
  });

  it('falls back to the directory name', () => {
    expect(projectKey(null, '/x/dir')).toBe('dir');
    expect(projectKey('', '/x/dir')).toBe('dir');
    expect(projectKey('not a url', '/x/dir')).toBe('dir');
    expect(projectKey('https://example.com/', '/x/dir')).toBe('dir');
  });

  it.each([
    ['/local/path:o/r', 'a colon inside a local path'],
    ['git@example.com:o/r\nx', 'a line break inside an scp-style remote'],
    ['https://example.com/o/r\nx', 'a line break inside a URL remote'],
    ['_https://example.com/o/r', 'a URL after a character no scheme starts with'],
    ['https://example.com//', 'a URL whose path is only slashes'],
    ['git@example.com:.git', 'a remote whose path is only .git'],
  ])('falls back to the directory name for %s (%s)', (url) => {
    expect(projectKey(url, '/x/dir')).toBe('dir');
  });
});

describe('isRecorded', () => {
  it('matches a glob against the full key', () => {
    expect(isRecorded('example.com/o/r', ['example.com/o/*'], false)).toBe(true);
    expect(isRecorded('example.com/o/r', ['x/*', 'example.com/o/r'], false)).toBe(true);
    expect(isRecorded('example.org/o/r', ['example.com/o/*'], false)).toBe(false);
    expect(isRecorded('example.com/o/r', ['o/*'], false)).toBe(false);
  });

  it('lets * match within one segment only', () => {
    expect(isRecorded('example.com/o/a/b', ['example.com/o/*'], false)).toBe(false);
  });

  it('lets ** match across segments', () => {
    expect(isRecorded('example.com/o/a/b', ['example.com/o/**'], false)).toBe(true);
    expect(isRecorded('example.com/o/r', ['**'], false)).toBe(true);
  });

  it('is not recorded without include or marker', () => {
    expect(isRecorded('o/r', [], false)).toBe(false);
  });

  it('is recorded with a marker', () => {
    expect(isRecorded('o/r', [], true)).toBe(true);
  });

  it('treats regex characters literally and anchors the match', () => {
    expect(isRecorded('o/r', ['o.r'], false)).toBe(false);
    expect(isRecorded('a.bxc', ['a.b.c'], false)).toBe(false);
    expect(isRecorded('xo/r', ['o/r'], false)).toBe(false);
    expect(isRecorded('o/rx', ['o/r'], false)).toBe(false);
  });
});
