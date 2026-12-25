import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { addDays } from '#lib/format/days.ts';
import { crowdingWeek } from '../crowding.ts';
import CrowdingWeek from './CrowdingWeek.svelte';

describe('the chart of today', () => {
	const today = '2026-10-27';
	const slots = [{ start: 540, end: 1080, occupancy: 30 }];
	const html = (answer: { day?: string; live?: boolean }) => {
		const answered = { day: today, minutes: 605, live: true, ...answer };
		const week = crowdingWeek({
			today,
			now: 700,
			status: { open: true, occupancy: 64, closes: undefined, opens: undefined, text: null },
			answered,
			forecast: { day: answered.day, slots },
			hours: undefined,
			history: [undefined, { day: addDays(today, -7), slots }]
		});
		return render(CrowdingWeek, { props: { week, today } }).body;
	};

	it('shows the figure of now as live', () => {
		expect(html({})).toContain('Live 11:40');
	});

	it('says when an older figure of today was, and not that it is live', () => {
		const text = html({ live: false });
		expect(text).toContain('Dato di oggi, 10:05');
		expect(text).not.toContain('Live');
	});

	it('shows nothing of yesterday’s answer, only what it knows of the weekday', () => {
		const text = html({ day: addDays(today, -1), live: false });
		expect(text).toContain('Previsione di mar 20 ott');
		expect(text).not.toMatch(/Live|Dato di/);
	});
});
