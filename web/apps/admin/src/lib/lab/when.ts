const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

/** "3 minutes ago" for today, else the date and time. */
export function when(ms: number, now = Date.now()): string {
	const minutes = Math.round((ms - now) / 60_000);
	if (minutes > -1) return 'just now';
	if (minutes > -60) return relative.format(minutes, 'minute');
	if (minutes > -12 * 60) return relative.format(Math.round(minutes / 60), 'hour');
	return date.format(ms);
}

export const fullDate = (ms: number) => date.format(ms);
