import { mkdirSync, renameSync, writeFileSync } from 'node:fs';

import { LAST_FLUSH_DIR_MODE, LAST_FLUSH_FILE_MODE, lastFlushFileOf, serializeLastFlush, type LastFlush } from './last-flush.ts';
import { fromThrowable, type Result } from './result.ts';
import { toIOError, type IOError } from './values.ts';

// For a process that is about to exit: no await can run there, so the write is synchronous.
export const writeLastFlushSync = (dataDir: string, record: LastFlush): Result<void, IOError> =>
  fromThrowable(() => {
    const file = lastFlushFileOf(dataDir);
    const temp = `${file}.${crypto.randomUUID()}.tmp`;
    mkdirSync(dataDir, { recursive: true, mode: LAST_FLUSH_DIR_MODE });
    writeFileSync(temp, serializeLastFlush(record), { mode: LAST_FLUSH_FILE_MODE });
    renameSync(temp, file);
  }, toIOError);
