/** Placeholder for a contract its owning slice has not merged yet. No shipped code may call this. */
export function notBuilt(name: string): never { throw new Error(`notBuilt:${name}`); }
