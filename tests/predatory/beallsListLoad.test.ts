/**
 * 0.5.0: an unreadable bundled Beall's List is a packaging fault and throws. Before, it returned
 * an EMPTY list, so every publisher read as "not on Beall's List" and every journal name as
 * free of predatory indicators: a clean screening that never ran.
 */
import { it, expect, jest } from '@jest/globals';

jest.unstable_mockModule('node:fs', () => ({
  readFileSync: () => { throw Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' }); },
}));
const { loadBeallsList, checkHeuristics } = await import('../../src/predatory/index.js');

it('a missing list throws instead of screening against nothing', () => {
  expect(() => loadBeallsList()).toThrow(/Beall's List could not be loaded/);
  expect(() => checkHeuristics('Journal of Rapid Publication', { heuristicSensitivity: 'high' })).toThrow(/could not be loaded/);
});
