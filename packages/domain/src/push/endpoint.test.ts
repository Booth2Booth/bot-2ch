import { describe, expect, it } from 'vitest';
import { isAllowedPushEndpoint } from './endpoint';

describe('isAllowedPushEndpoint', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://push.services.mozilla.com/abc',
    'https://web.push.apple.com/QGx',
    'https://api.push.apple.com/3/device/abc',
    'https://wns2-par02p.notify.windows.com/w/?token=abc',
  ])('allows %s', (url) => {
    expect(isAllowedPushEndpoint(url)).toBe(true);
  });

  it.each([
    ['plain http', 'http://fcm.googleapis.com/fcm/send/abc'],
    ['a look-alike suffix', 'https://fcm.googleapis.com.evil.test/x'],
    ['a look-alike prefix', 'https://evilfcm.googleapis.com/x'],
    ['the bare apple domain', 'https://push.apple.com/x'],
    ['user info', 'https://user@fcm.googleapis.com/x'],
    ['a password only', 'https://:pw@fcm.googleapis.com/x'],
    ['a port', 'https://fcm.googleapis.com:8443/x'],
    ['an internal host', 'https://localhost/x'],
    ['not a URL', 'fcm.googleapis.com/x'],
    ['an IP address', 'https://127.0.0.1/x'],
  ])('refuses %s', (_name, url) => {
    expect(isAllowedPushEndpoint(url)).toBe(false);
  });
});
