/**
 * Splits a script into single statements on `;`, ignoring semicolons inside
 * quotes, identifiers and comments. Android's SQLite API runs one statement
 * per call, so the native driver sends migration scripts statement by statement.
 * A CREATE TRIGGER statement keeps its BEGIN … END body whole: semicolons
 * inside it do not end the statement.
 */
const TRIGGER_START = /^\s*CREATE\s+(?:TEMP\s+|TEMPORARY\s+)?TRIGGER\b/i;
const TRIGGER_END = /\bEND\s*$/i;

/** A trigger whose body has not reached its closing END yet. */
const isOpenTrigger = (statement: string) =>
  TRIGGER_START.test(statement) && !TRIGGER_END.test(statement);

export const splitSqlStatements = (script: string): string[] => {
  const statements: string[] = [];
  let current = '';
  let index = 0;
  while (index < script.length) {
    const char = script[index]!;
    const next = script[index + 1];
    if (char === '-' && next === '-') {
      const end = script.indexOf('\n', index);
      index = end === -1 ? script.length : end + 1;
      current += ' ';
      continue;
    }
    if (char === '/' && next === '*') {
      const end = script.indexOf('*/', index + 2);
      index = end === -1 ? script.length : end + 2;
      current += ' ';
      continue;
    }
    if (char === "'" || char === '"' || char === '`' || char === '[') {
      const close = char === '[' ? ']' : char;
      let end = index + 1;
      while (end < script.length) {
        if (script[end] === close) {
          if (close !== ']' && script[end + 1] === close) {
            end += 2;
            continue;
          }
          break;
        }
        end += 1;
      }
      current += script.slice(index, end + 1);
      index = end + 1;
      continue;
    }
    if (char === ';') {
      if (isOpenTrigger(current)) {
        current += char;
        index += 1;
        continue;
      }
      if (current.trim()) statements.push(current.trim());
      current = '';
      index += 1;
      continue;
    }
    current += char;
    index += 1;
  }
  if (current.trim()) statements.push(current.trim());
  return statements;
};
