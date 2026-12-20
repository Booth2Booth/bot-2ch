// Prints a new VAPID key pair as JSON on stdout. Pipe it into `cf workers secrets update`; never commit it.
// Run: pnpm exec tsx scripts/generate-vapid-keys.ts
import { generateVAPIDKeys } from './lib/vapid-keys';

process.stdout.write(`${JSON.stringify(await generateVAPIDKeys())}\n`);
