/**
 * Test-only: import it first. Services keep a reference to `Date.now` from when they load, which Jest's fake clock,
 * installed later, would never reach. This one looks the clock up at each call.
 */
const RealDate = Date;
const realNow = Date.now;
Date.now = () => (globalThis.Date === RealDate ? realNow() : globalThis.Date.now());

export {};
