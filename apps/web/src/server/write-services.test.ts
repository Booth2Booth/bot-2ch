import { afterEach, describe, expect, it, vi } from 'vitest';

import { fakeEnv, fakeExecutionContext } from './env.fixture';
import { fakeServices } from './services/fake.fixture';
import { makeWriteServices } from './write-services';

describe('makeWriteServices', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('logs the names of malformed limit vars to Workers Logs, never their values', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    makeWriteServices(fakeEnv({ MAX_ATTACHMENT_BYTES: '20GiB', STORAGE_QUOTA_BYTES: 'lots' }), fakeExecutionContext(), fakeServices().realtime);

    expect(logged.mock.calls).toEqual([['[limits] malformed vars, using the defaults:', 'MAX_ATTACHMENT_BYTES, STORAGE_QUOTA_BYTES']]);
  });

  it('logs nothing when every limit var is well formed', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    makeWriteServices(fakeEnv(), fakeExecutionContext(), fakeServices().realtime);

    expect(logged).not.toHaveBeenCalled();
  });
});
