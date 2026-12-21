declare const brand: unique symbol;

/** A nominal type: a string that the type system keeps apart from plain strings. */
export type Brand<T, B extends string> = T & { readonly [brand]: B };

/** Identifier of a domain entity, branded by entity kind (for example `EntityId<'journal-entry'>`). */
export type EntityId<K extends string = string> = Brand<string, K>;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Creates a new random entity identifier (UUID v4, generated on the device). */
export const createId = <K extends string>(): EntityId<K> =>
  globalThis.crypto.randomUUID() as EntityId<K>;

/** Returns true when the value is a well-formed entity identifier. */
export const isEntityId = <K extends string>(value: string): value is EntityId<K> =>
  UUID_PATTERN.test(value);
