/**
 * Test-only. Import it before anything else: several services keep the `Date.now` they find when they load, so a
 * spy added later never reaches them. Each test file has its own globals, so nothing needs restoring.
 */
let current = 0;
Date.now = () => current;
export const setNow = (at: number) => { current = at; };

/** Local wall-clock time on a day key, so day boundaries hold in any time zone. */
export const at = (day: string, clock = '12:00') => new Date(`${day}T${clock}:00`).getTime();
/** Thursday; its training week began on Monday 7 December. */
export const today = '2026-12-10';
