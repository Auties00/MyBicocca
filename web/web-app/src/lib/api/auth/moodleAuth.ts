export const MOODLE_URL = 'https://elearning.unimib.it';

/** The tokens Moodle's mobile launch callback delivers: `wsToken` for API calls, `privateToken` for autologin. */
export interface MoodleTokens {
	wsToken: string;
	privateToken: string | null;
}

/**
 * Decodes the Base64 `token=` payload from Moodle's `launch.php` callback (`signature:::wsToken:::privateToken`).
 * Returns `null` if the payload is malformed or missing a valid `wsToken`.
 */
export function parseMoodleCallbackToken(encoded: string): MoodleTokens | null {
	try {
		const raw = encoded.trim();
		if (raw === '') return null;
		const normalized = decodeURIComponent(raw).replace(/-/g, '+').replace(/_/g, '/');
		const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
		const parts = atob(padded).split(':::');
		const wsToken = parts[1]?.trim() ?? '';
		if (!wsToken) return null;
		const privateToken = parts[2]?.trim() || null;
		return { wsToken, privateToken };
	} catch {
		return null;
	}
}
