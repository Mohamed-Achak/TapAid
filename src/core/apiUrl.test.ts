import test from 'node:test';
import assert from 'node:assert/strict';
import {buildApiUrl, normalizeApiBaseUrl} from './apiUrl';

test('normalizeApiBaseUrl returns empty string for blank input and strips trailing slashes', () => {
  assert.equal(normalizeApiBaseUrl(''), '');
  assert.equal(normalizeApiBaseUrl('   '), '');
  assert.equal(normalizeApiBaseUrl('https://api.tapaid.app///'), 'https://api.tapaid.app');
  assert.equal(normalizeApiBaseUrl('http://192.168.1.50:3000/'), 'http://192.168.1.50:3000');
});

test('normalizeApiBaseUrl rejects non-http/https or malformed URLs', () => {
  assert.throws(() => normalizeApiBaseUrl('not-a-url'));
  assert.throws(() => normalizeApiBaseUrl('ftp://example.com'));
});

test('buildApiUrl resolves relative paths in web mode and absolute URLs in mobile native mode', () => {
  assert.equal(buildApiUrl('/api/v1/bootstrap'), '/api/v1/bootstrap');
  assert.equal(buildApiUrl('api/v1/events', ''), '/api/v1/events');
  assert.equal(
    buildApiUrl('/api/v1/events', 'https://tapaid-core.example.com/'),
    'https://tapaid-core.example.com/api/v1/events'
  );
});
