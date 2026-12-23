// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  buildRequest,
  generateCurlSnippet,
  generateFetchSnippet,
  interpolateVariables,
} from '../../src/apps/httpclient/http-core.js';

describe('http-core', () => {
  it('interpolates environment variables', () => {
    const vars = { baseUrl: 'https://api.example.com', token: 'secret123' };
    const url = interpolateVariables('{{baseUrl}}/users/{{userId}}', vars);
    expect(url).toBe('https://api.example.com/users/{{userId}}');

    const auth = interpolateVariables('Bearer {{token}}', vars);
    expect(auth).toBe('Bearer secret123');
  });

  it('generates curl snippet', () => {
    const cmd = generateCurlSnippet({
      method: 'POST',
      url: 'https://api.example.com/login',
      headers: { 'Content-Type': 'application/json' },
      body: '{"user":"test"}',
    });
    expect(cmd).toContain('curl -X POST "https://api.example.com/login"');
    expect(cmd).toContain('-H "Content-Type: application/json"');
    expect(cmd).toContain('-d "{\\"user\\":\\"test\\"}"');
  });

  it('generates fetch snippet', () => {
    const js = generateFetchSnippet({
      method: 'GET',
      url: 'https://api.example.com/items',
    });
    expect(js).toContain('fetch("https://api.example.com/items"');
    expect(js).toContain('"method": "GET"');
  });

  it('sends the parameters and the Basic login of the form', () => {
    const form = {
      method: 'GET',
      url: '{{baseUrl}}/users?page=2#top',
      params: 'limit=10\nq={{q}} & b\n',
      headers: 'A: b',
    };
    const request = buildRequest({ ...form, authType: 'basic', secret: 'jö:{{token}}' }, { token: 'pw' });
    expect(request.url).toBe('{{baseUrl}}/users?page=2&limit=10&q={{q}}%20%26%20b#top');
    expect(request.headers).toEqual({ A: 'b', Authorization: 'Basic asO2OnB3' });
    expect(buildRequest({ method: 'GET', url: 'https://a.example/' }).url).toBe('https://a.example/');
    // The name of a variable stays: it is filled in when the request is sent.
    expect(buildRequest({ ...form, authType: 'bearer', secret: '{{token}}' }).headers.Authorization).toBe(
      'Bearer {{token}}',
    );
  });
});
