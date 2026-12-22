/**
 * Compile-time assertions (d-9fb101). ts-jest under `npm test` transpiles without type-checking,
 * so a `@ts-expect-error` in a test file is never enforced there. This runs tsc on
 * tests/types/*.types.ts instead. Two-sided: a planted type error must make the same compile fail,
 * so a compile that checks nothing cannot pass.
 */
import { describe, it, expect } from '@jest/globals';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const TSC = resolve('node_modules/typescript/bin/tsc');
const tsc = (project: string) => spawnSync(process.execPath, [TSC, '-p', project], { encoding: 'utf8', windowsHide: true });

describe('compile-time assertions', () => {
  it('tests/types compiles: every @ts-expect-error there is still an error', () => {
    const r = tsc('tests/types/tsconfig.json');
    expect(r.stdout + r.stderr).toBe('');
    expect(r.status).toBe(0);
  }, 120_000);
  it('control: a planted type error fails the same compile', () => {
    mkdirSync(resolve('tmp'), { recursive: true }); // absent in a fresh clone
    const dir = mkdtempSync(join(resolve('tmp'), 'types-'));
    try {
      writeFileSync(join(dir, 'planted.types.ts'), "export const n: number = 'not a number';\n");
      writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({ extends: resolve('tests/types/tsconfig.json'), include: ['./*.types.ts'], exclude: [] }));
      const r = tsc(join(dir, 'tsconfig.json'));
      expect(r.status).not.toBe(0);
      expect(r.stdout).toMatch(/TS2322/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
