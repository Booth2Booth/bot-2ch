import { describe, expect, it } from 'vitest';
import { maskAuthor, summarizeMcpRequest } from './mask-author';

describe('maskAuthor', () => {
  it.each([
    ['名無し#secret', '名無し#***'],
    ['名無し#a#b', '名無し#***'],
    ['#secret', '#***'],
    ['名無し#', '名無し#***'],
    ['名無し', '名無し'],
    ['a\nb#s3\ncret', 'ab#***'],
    [`${'n'.repeat(65)}#secret`, `${'n'.repeat(64)}…#***`],
    [`${'n'.repeat(63)}#secret`, `${'n'.repeat(63)}#***`],
    ['n'.repeat(65), `${'n'.repeat(64)}…`],
    ['', ''],
  ])('%j → %j', (author, expected) => {
    expect(maskAuthor(author)).toBe(expected);
  });
});

describe('summarizeMcpRequest', () => {
  it('names the tool and masks the author of a tools/call', () => {
    const body = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'post', arguments: { author: 'bot#s3cret', body: 'hello' } } };

    expect(summarizeMcpRequest(body)).toBe('tools/call post author=bot#***');
  });

  it('omits the author when the call has none', () => {
    expect(summarizeMcpRequest({ method: 'tools/call', params: { name: 'list_boards', arguments: {} } })).toBe('tools/call list_boards');
  });

  it('ignores a non-string author', () => {
    expect(summarizeMcpRequest({ method: 'tools/call', params: { name: 'post', arguments: { author: 1 } } })).toBe('tools/call post');
  });

  it('shows only the method of other requests', () => {
    expect(summarizeMcpRequest({ method: 'tools/list', params: {} })).toBe('tools/list');
    expect(summarizeMcpRequest({ method: 'initialize' })).toBe('initialize');
  });

  it('ignores a non-string tool name', () => {
    expect(summarizeMcpRequest({ method: 'tools/call', params: { name: 3, arguments: { author: 'a#b' } } })).toBe('tools/call author=a#***');
  });

  it('summarizes each message of a batch', () => {
    expect(summarizeMcpRequest([{ method: 'tools/list' }, { method: 'tools/call', params: { name: 'post', arguments: { author: 'a#b' } } }])).toBe('tools/list; tools/call post author=a#***');
  });

  it('keeps every value on one line, without control or invisible characters', () => {
    const body = { method: 'tools/call\nGET /a', params: { name: 'po\u2028st\u202e', arguments: { author: 'a\r\nb\u200b#s3cret\nx' } } };

    expect(summarizeMcpRequest(body)).toBe('tools/callGET /a post author=ab#***');
  });

  it('cuts a long method and a long tool name', () => {
    expect(summarizeMcpRequest({ method: 'm'.repeat(65), params: { name: 't'.repeat(65) } })).toBe(`${'m'.repeat(64)}… ${'t'.repeat(64)}…`);
  });

  it('summarizes at most ten messages of a batch and counts the rest', () => {
    const batch = (size: number) => Array.from({ length: size }, () => ({ method: 'ping' }));
    const ten = Array.from({ length: 10 }, () => 'ping').join('; ');

    expect(summarizeMcpRequest(batch(10))).toBe(ten);
    expect(summarizeMcpRequest(batch(11))).toBe(`${ten}; +1 more`);
    expect(summarizeMcpRequest(batch(500))).toBe(`${ten}; +490 more`);
  });

  it.each([null, 'text', 42, {}, { method: 7 }, { params: { arguments: { author: 'a#b' } } }])('says nothing about %j', (body) => {
    expect(summarizeMcpRequest(body)).toBe('');
  });
});
