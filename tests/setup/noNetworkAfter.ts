/**
 * Fails a test file that tried to reach the real network, even when the library caught the
 * error (d-22bde8; the recorder is tests/setup/noNetwork.ts).
 */
import { afterAll } from '@jest/globals';

afterAll(() => {
  const hits: string[] = (globalThis as any).__referencecheckNetworkHits ?? [];
  if (hits.length > 0) {
    const hosts = [...new Set(hits)].join(', ');
    hits.length = 0;
    throw new Error(`this test file reached the real network (${hosts}); mock the request (tests/setup/noNetwork.ts)`);
  }
});
