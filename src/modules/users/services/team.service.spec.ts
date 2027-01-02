import { stateOf } from './team.service';

const now = new Date('2026-12-30T03:00:00Z');
const later = new Date('2026-12-30T03:10:00Z');
const account = { isActive: true, lockedUntil: null, isPasswordTemp: false };

describe('State of an account', () => {
  it.each([
    [{}, 'IN_USE'],
    [{ isPasswordTemp: true }, 'NEW'],
    [{ lockedUntil: later, isPasswordTemp: true }, 'PAUSED'],
    [{ lockedUntil: now }, 'IN_USE'],
    [{ isActive: false, lockedUntil: later }, 'LOCKED'],
  ])('%j: %s', (values, state) => {
    expect(stateOf({ ...account, ...values }, now)).toBe(state);
  });
});
