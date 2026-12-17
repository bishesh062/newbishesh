import { describe, expect, it } from 'vitest';
import { RED_FLAGS } from './redFlags.js';
import { RED_FLAGS as SERVER_RED_FLAGS } from '../../../server/src/modules/symptoms/ruleset.js';

describe('bundled danger signs', () => {
  it('match the server rule set exactly (ids, questions and first-aid advice)', () => {
    expect(RED_FLAGS).toEqual(SERVER_RED_FLAGS.map(({ id, question, advice }) => ({ id, question, advice })));
  });
});
