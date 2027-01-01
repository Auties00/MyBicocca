const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const time = new Intl.DateTimeFormat('en-GB', { timeStyle: 'short' });
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' });
const shortDay = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const dayAndYear = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long' });

/** "3 minutes ago" for today, else the date and time. */
export function when(ms: number, now = Date.now()): string {
	const minutes = Math.round((ms - now) / 60_000);
	if (minutes > -1) return 'just now';
	if (minutes > -60) return relative.format(minutes, 'minute');
	if (minutes > -12 * 60) return relative.format(Math.round(minutes / 60), 'hour');
	return date.format(ms);
}

/** "5 min ago", "3 h ago", "12 d ago". */
export function briefly(ms: number, now = Date.now()): string {
	const minutes = Math.round((now - ms) / 60_000);
	if (minutes < 1) return 'now';
	if (minutes < 60) return `${minutes} min ago`;
	const hours = Math.round(minutes / 60);
	return hours < 24 ? `${hours} h ago` : `${Math.round(hours / 24)} d ago`;
}

/** "14:32" for today, "Yesterday", or "29 Dec". */
export function shortly(ms: number, now = Date.now()): string {
	const days = [now, now - 86_400_000].map((at) => new Date(at).toDateString());
	const at = days.indexOf(new Date(ms).toDateString());
	return at === 0 ? time.format(ms) : at === 1 ? 'Yesterday' : shortDay.format(ms);
}

/** The same without the time, for what is only known to the hour: "on 21 December". */
export function lastSeen(ms: number, now = Date.now()): string {
	return now - ms < 12 * 60 * 60_000 ? when(ms, now) : `on ${dayOf(ms, now)}`;
}

export const fullDate = (ms: number) => date.format(ms);
/** "14:32". */
export const clockTime = (ms: number) => time.format(ms);

/** "21 December 2026". */
export const fullDay = (ms: number) => dayAndYear.format(ms);

/** "21 December", with the year if it was another one. */
export const dayOf = (ms: number, now = Date.now()) =>
	new Date(ms).getFullYear() === new Date(now).getFullYear() ? day.format(ms) : fullDay(ms);
