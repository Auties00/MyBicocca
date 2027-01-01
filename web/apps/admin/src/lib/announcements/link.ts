/** Where a typed address leads, also without "https://"; null if nowhere that a text may link to. */
export function linkFrom(typed: string): string | null {
	const address = typed.trim();
	if (/^[^\s@/:]+@[^\s@/]+\.[a-z]{2,}$/i.test(address)) return `mailto:${address}`;
	if (/^mailto:[^\s@]+@\S+$/i.test(address)) return address;
	const url = URL.parse(/^[a-z][a-z0-9+.-]*:/i.test(address) ? address : `https://${address}`);
	if (!url || !['http:', 'https:'].includes(url.protocol)) return null;
	return /\.[a-z0-9-]{2,}$/i.test(url.hostname) ? url.href : null;
}
