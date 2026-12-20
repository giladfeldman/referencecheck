/**
 * The network block works (two-sided control for tests/setup/noNetwork.ts, d-22bde8): a real
 * HTTPS request from a test is refused and recorded. The record is cleared here, because this
 * file reaches the network on purpose.
 */
import { it, expect } from '@jest/globals';
import https from 'node:https';

it('a real request from a test is refused and recorded', async () => {
  const err = await new Promise<any>((resolve) => {
    try {
      const req = https.get('https://api.crossref.org/works/10.1038/nature12373', () => resolve(null));
      req.on('error', resolve);
    } catch (e) { resolve(e); }
  });
  expect(String(err?.message)).toMatch(/test reached the real network \(api\.crossref\.org\)/);
  const hits: string[] = (globalThis as any).__referencecheckNetworkHits;
  expect(hits).toContain('api.crossref.org');
  hits.length = 0;
});
