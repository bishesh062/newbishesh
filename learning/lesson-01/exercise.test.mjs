import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDuration, parseRupees } from './exercise.mjs';

function check(fn, cases) {
  for (const [input, expected] of cases) {
    test(`${fn.name}(${JSON.stringify(input)}) -> ${JSON.stringify(expected)}`, () => assert.equal(fn(input), expected));
  }
}

check(formatDuration, [[45, '45 min'], [60, '1 h'], [90, '1 h 30 min'], [0, '0 min'], [null, '—'], [undefined, '—'], ['abc', '—']]);
check(parseRupees, [['1250.50', 125050], ['19.99', 1999], [0, 0], ['', null], ['   ', null], ['abc', null], [null, null], [undefined, null], [-5, null]]);
