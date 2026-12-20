import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const FLUSH_CHILD = fileURLToPath(new URL('./flush-child.ts', import.meta.url));

const ignore = (): void => undefined;

/**
 * Starts flush-child.ts apart from the hook, so the hook returns before the summary and the post are done.
 * On Windows a detached child gets a console of its own: windowsHide keeps it from showing as a window on every Stop.
 */
export const spawnFlush = (sessionID: string, cwd: string): void => {
  const child = spawn(process.execPath, [FLUSH_CHILD, sessionID, cwd], { detached: true, stdio: 'ignore', env: process.env, windowsHide: true });
  child.on('error', ignore);
  child.unref();
};
