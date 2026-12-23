import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

describe('the push-lease migration', () => {
  it('gives every browser already subscribed the full lease, however old its row', async () => {
    const db = env.MIGRATION_DB;
    const migrations = env.TEST_MIGRATIONS;
    const cut = migrations.findIndex((migration) => migration.name.includes('push_last_confirmed'));
    expect(cut).toBeGreaterThan(0);
    await applyD1Migrations(db, migrations.slice(0, cut));
    await db.prepare("INSERT INTO push_subscriptions (endpoint, principal, p256dh, auth, created_at) VALUES ('e1', 'a', 'p', 'a', 1)").run();

    const before = Date.now();
    await applyD1Migrations(db, migrations.slice(0, cut + 1));

    const row = await db.prepare('SELECT last_confirmed_at AS confirmed FROM push_subscriptions').first<{ confirmed: number }>();
    // unixepoch() counts whole seconds.
    expect(row?.confirmed).toBeGreaterThan(before - 60_000);
  });
});
