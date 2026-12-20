// Where the web app this suite tests lives in the repository: the one place that names it, so the day
// the app moves (web/apps/consumer on the onboarding redesign) only this line changes.
import { fileURLToPath } from 'node:url';

/** The web app's folder, with a trailing separator. */
export const APP_DIR = fileURLToPath(new URL('../../../web-app/', import.meta.url));

/** A path inside the web app's folder. */
export const appPath = (...parts: string[]) => APP_DIR + parts.join('/');
