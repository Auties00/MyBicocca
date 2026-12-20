// Where the web app this suite tests lives in the repository (web/apps/consumer): the one place that
// names it, so the day the app moves only this line changes.
import { fileURLToPath } from 'node:url';

/** The web app's folder, with a trailing separator. */
export const APP_DIR = fileURLToPath(new URL('../../../apps/consumer/', import.meta.url));

/** A path inside the web app's folder. */
export const appPath = (...parts: string[]) => APP_DIR + parts.join('/');
