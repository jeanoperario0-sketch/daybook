export const PIN_LENGTH = 6;

export type PinProblem = 'length' | 'digits' | 'too-simple';

const SEQUENCES = '01234567890 9876543210';

/** A PIN is six digits and not trivially guessable (one repeated digit or a straight run). */
export const validatePin = (pin: string): { ok: true } | { ok: false; problem: PinProblem } => {
  if (!/^\d*$/.test(pin)) return { ok: false, problem: 'digits' };
  if (pin.length !== PIN_LENGTH) return { ok: false, problem: 'length' };
  if (/^(\d)\1+$/.test(pin) || SEQUENCES.includes(pin)) return { ok: false, problem: 'too-simple' };
  return { ok: true };
};
