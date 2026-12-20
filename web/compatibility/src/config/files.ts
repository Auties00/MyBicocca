// The data files under config/ that more than one module reads or writes.
import { fileURLToPath } from 'node:url';

/** Each target's measured minutes: the plan reads it, the publish step writes it, the pins job refreshes it. */
export const DURATIONS_FILE = fileURLToPath(new URL('./durations.json', import.meta.url));
/** The StatCounter snapshot the supported releases come from; the pins job moves it to a newer month. */
export const STATCOUNTER_FILE = fileURLToPath(new URL('./statcounter.json', import.meta.url));
