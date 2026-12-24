import { describe, expect, it } from 'vitest';
import { URL_STOPS } from './url-stops';

describe('URL_STOPS', () => {
  it('holds only punctuation, symbols and spaces, once each', () => {
    expect(URL_STOPS).toMatch(/^[\p{P}\p{S}\p{Z}]+$/u);
    expect(new Set(URL_STOPS).size).toBe(URL_STOPS.length);
  });

  it.each(Array.from('ー々〇・･／〜～…‥“”’＆＝＃％◆Ａ１ｱ'))('leaves %s to the URL', (char) => {
    expect(URL_STOPS).not.toContain(char);
  });
});
