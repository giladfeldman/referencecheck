/**
 * No unit test reaches the real network (d-22bde8).
 *
 * A test that calls a live API passes or fails with the API, not with the code: during a DNS
 * outage on 2026-12-10 a test that had silently been calling Unpaywall failed, and a live call
 * left a socket open that made Jest force-exit a worker. Every outbound TCP connection made from a
 * test process now throws, naming the host. The live end-to-end checks are scripts
 * (`scripts/live-check.mjs`, `scripts/openretractions-probe.mjs`), not Jest tests.
 *
 * Child processes a test spawns (the docs quickstart gate builds and runs the README block) are
 * separate processes and are not affected. Loopback connections are allowed.
 *
 * Library code often catches a request error and reports "could not check", so the throw alone
 * can pass a test. Every attempt is therefore also recorded, and tests/setup/noNetworkAfter.ts
 * fails the test file in afterAll when any was made.
 */
import net from 'node:net';

const LOOPBACK = /^(?:localhost|127\.\d+\.\d+\.\d+|::1|\[::1\])$/i;

function hostOf(args: unknown[]): string {
  const a = args[0];
  if (a && typeof a === 'object') {
    const o = a as { host?: string; hostname?: string; path?: string };
    if (o.path) return 'loopback';
    return String(o.host ?? o.hostname ?? 'localhost');
  }
  if (typeof a === 'number') return typeof args[1] === 'string' ? args[1] : 'localhost';
  return String(a ?? 'localhost');
}

const hits: string[] = ((globalThis as any).__referencecheckNetworkHits ??= []);

const realConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function patchedConnect(this: net.Socket, ...args: any[]) {
  const host = hostOf(args);
  if (host !== 'loopback' && !LOOPBACK.test(host)) {
    hits.push(host);
    throw new Error(`test reached the real network (${host}); mock the request instead (tests/setup/noNetwork.ts)`);
  }
  return (realConnect as any).apply(this, args);
} as typeof net.Socket.prototype.connect;
