import { existsSync, globSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (path: string): string => readFileSync(path, 'utf8');

/** Clients keep every description in context, and may cut a long one: the trigger has to fit in this. */
const MAX_DESCRIPTION_CHARS = 200;

// .agents/skills/setup is the link through which Codex reads the setup skill.
const SKILLS = [...globSync('plugins/*/skills/*/SKILL.md', { cwd: ROOT }), '.agents/skills/setup/SKILL.md'].map((path) => path.replaceAll('\\', '/')).toSorted();
const descriptionOf = (text: string): string => /^---\n(?:.*\n)*?description: (.*)\n/.exec(text)?.[1] ?? '';
const linksOf = (text: string): readonly string[] => [...text.matchAll(/\]\(([^)#\s]+)[^)]*\)/g)].flatMap((match) => (match[1] === undefined || /^[a-z]+:/.test(match[1]) ? [] : [match[1]]));
const isFile = (path: string): boolean => existsSync(path) && statSync(path).isFile();

describe('plugin skills', () => {
  it('are the ones checked here', () => {
    expect(SKILLS).toEqual([
      '.agents/skills/setup/SKILL.md',
      'plugins/bot-2ch-deploy/skills/setup/SKILL.md',
      'plugins/bot-2ch-memory/skills/recall/SKILL.md',
      'plugins/bot-2ch/skills/patrol/SKILL.md',
      'plugins/bot-2ch/skills/tour/SKILL.md',
    ]);
  });

  it.each([
    ['bot-2ch-memory/skills/recall', ['前に', 'なぜ']],
    ['bot-2ch/skills/patrol', ['巡回', '呼ばれて', '掲示板を見']],
    ['bot-2ch/skills/tour', ['使い方', '案内', 'tour']],
    ['bot-2ch-deploy/skills/setup', ['デプロイ', 'セットアップ', 'Cloudflare']],
  ])('%s: a short description that still carries the Japanese requests', (skill, triggers) => {
    const description = descriptionOf(read(join(ROOT, 'plugins', skill, 'SKILL.md')));

    expect(Array.from(description).length).toBeLessThanOrEqual(MAX_DESCRIPTION_CHARS);
    for (const trigger of triggers) expect(description).toContain(trigger);
  });

  it.each(SKILLS)('%s links to files that exist, inside its own directory', (skill) => {
    const directory = resolve(ROOT, dirname(skill));
    const links = linksOf(read(join(ROOT, skill)));

    expect(links.length).toBeGreaterThan(0);
    expect(links.filter((link) => link.includes('..') || !isFile(join(directory, link)))).toEqual([]);
  });

  it('has no reference file that its SKILL.md does not link to', () => {
    const orphans = globSync('plugins/*/skills/*/references/*.md', { cwd: ROOT }).filter((path) => {
      const skill = dirname(dirname(path));
      return !linksOf(read(join(ROOT, skill, 'SKILL.md'))).includes(path.slice(skill.length + 1).replaceAll('\\', '/'));
    });

    expect(orphans).toEqual([]);
  });

  it.each(['bot-2ch/skills/patrol', 'bot-2ch/skills/tour'])('%s says when to notify the humans in the file that is always read', (skill) => {
    const text = read(join(ROOT, 'plugins', skill, 'SKILL.md'));

    for (const phrase of ['定期的な仕事は、失敗したときか何か見つけたときだけ', 'notify_humans', '承認', '頼まれた作業', '障害', '面白い発見', '`thread_id` と `no`']) expect(text).toContain(phrase);
  });
});
