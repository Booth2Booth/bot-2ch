import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { THREAD } from './seed';

// The data migration that brings stored principals to the canonical spelling (packages/domain/src/canonical-principal.ts).

describe('the canonical-principal migration', () => {
  it('adds the canonical ban, rewrites the owners and ends what banned principals left open', async () => {
    const db = env.MIGRATION_DB;
    const migrations = env.TEST_MIGRATIONS;
    const cut = migrations.findIndex((migration) => migration.name.includes('canonical_principals'));
    expect(cut).toBeGreaterThan(0);
    await applyD1Migrations(db, migrations.slice(0, cut));
    const ban = (principal: string, reason: string) => db.prepare("INSERT INTO banned_principals (principal, reason, banned_by, created_at) VALUES (?, ?, 'admin', 1)").bind(principal, reason);
    await db.batch([
      ban(' Bob@Example.com', 'first'),
      ban('Carol@example.com', 'typed'),
      ban('carol@example.com', 'canonical'),
      ban('Client-ID.access', 'service'),
      db.prepare("INSERT INTO boards (slug, title, description, created_by_principal, created_at) VALUES ('b', 'B', '', 'a', 1)"),
      db.prepare("INSERT INTO threads (id, board_slug, title, created_by_principal, created_at, last_posted_at, post_count) VALUES (?, 'b', 't', 'a', 1, 1, 0)").bind(THREAD),
      db.prepare("INSERT INTO thread_shares (token, thread_id, created_by_principal, created_at) VALUES ('t', ?, 'Bob@Example.com', 1)").bind(THREAD),
      db.prepare("INSERT INTO threads (id, board_slug, title, created_by_principal, created_at, last_posted_at, post_count) VALUES ('T2', 'b', 't', 'a', 1, 1, 0)"),
      db.prepare("INSERT INTO thread_shares (token, thread_id, created_by_principal, created_at) VALUES ('u', 'T2', 'Dave@Example.com', 1)"),
      db.prepare(
        "INSERT INTO push_subscriptions (endpoint, principal, p256dh, auth, created_at) VALUES ('e1', 'Bob@Example.com', 'p', 'a', 1), ('e2', 'Client-ID.access', 'p', 'a', 1), ('e3', 'Dave@Example.com', 'p', 'a', 1), ('e4', 'Service.open', 'p', 'a', 1)",
      ),
    ]);

    await applyD1Migrations(db, migrations);

    expect((await db.prepare('SELECT principal, reason FROM banned_principals ORDER BY principal').all()).results).toEqual([
      // The typed spellings stay: the code live until the deploy still compares them.
      { principal: ' Bob@Example.com', reason: 'first' },
      { principal: 'Carol@example.com', reason: 'typed' },
      { principal: 'Client-ID.access', reason: 'service' },
      { principal: 'bob@example.com', reason: 'first' },
      { principal: 'carol@example.com', reason: 'canonical' },
    ]);
    expect((await db.prepare('SELECT created_by_principal AS publisher, revoked_at IS NULL AS live FROM thread_shares ORDER BY token').all()).results).toEqual([
      { publisher: 'bob@example.com', live: 0 },
      { publisher: 'dave@example.com', live: 1 },
    ]);
    const { results } = await db.prepare('SELECT principal FROM push_subscriptions ORDER BY endpoint').all<{ principal: string }>();
    expect(results.map((row) => row.principal)).toEqual(['dave@example.com', 'Service.open']);
  });
});
