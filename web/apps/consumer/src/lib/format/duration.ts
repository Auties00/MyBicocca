import { cached, intlLocale } from './locale.ts';

type Duration = Partial<Record<'days' | 'hours' | 'minutes' | 'seconds', number>>;

export function durationLong(parts: Duration): string {
	const tag = intlLocale();
	if (typeof Intl.DurationFormat === 'function') {
		const options = { style: 'long' } as const;
		return cached('duration', tag, options, () => new Intl.DurationFormat(tag, options)).format(
			parts
		);
	}
	const labels = [];
	for (const [key, value] of Object.entries(parts)) {
		if (!value) continue;
		const options = { style: 'unit', unit: key.slice(0, -1), unitDisplay: 'long' } as const;
		labels.push(
			cached('number', tag, options, () => new Intl.NumberFormat(tag, options)).format(value)
		);
	}
	return cached('list', tag, {}, () => new Intl.ListFormat(tag)).format(labels);
}
