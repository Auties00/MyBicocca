// Time zones and daylight saving. The app keeps the university's time: its calendar's "today" and its
// now-line are Rome's wall clock (the app's lib/features/calendar/clock.svelte.ts), whatever zone the
// device is in. So the device is set to Rome, New York and Tokyo in turn (`apply({ timeZone })`), the
// demo's clock (`site.now`) to moments where the zones disagree about the date, and the week must mark
// Rome's day as today, the now-line read Rome's time, and the pages lay out:
// - 00:10 and 23:50 in Rome on 29 March and 25 October 2026, the days the clocks change (23 and 25
//   hours long): at 00:10 Rome New York is still on the day before; at 23:50 Rome Tokyo is already on
//   the next day;
// - 10:15 in Rome on both days (after the change), and on the app's own reference day, where the
//   now-line shows within the day's hours and must read 10:15 in every zone.
import { NOW } from '../../site/contract.ts';
import { area, scenario } from '../context.ts';
import { apply } from '../settings.ts';
import { audit, fatal, sought, until, visit } from '../steps.ts';
import { messageOf } from '../../errors.ts';

interface Moment {
	name: string;
	/** The demo's clock. */
	at: number;
	/** Today in Rome: the day of the month the week marks. */
	day: number;
	/** Rome's time the now-line must read, where it is within the day's hours. */
	now?: string;
}

const MOMENTS: Moment[] = [
	{ name: '00:10 on 29 March', at: Date.parse('2026-03-29T00:10:00+01:00'), day: 29 },
	{ name: '10:15 on 29 March', at: Date.parse('2026-03-29T10:15:00+02:00'), day: 29, now: '10:15' },
	{ name: '23:50 on 29 March', at: Date.parse('2026-03-29T23:50:00+02:00'), day: 29 },
	{ name: '00:10 on 25 October', at: Date.parse('2026-10-25T00:10:00+02:00'), day: 25 },
	{ name: '10:15 on 25 October', at: Date.parse('2026-10-25T10:15:00+01:00'), day: 25, now: '10:15' },
	{ name: '23:50 on 25 October', at: Date.parse('2026-10-25T23:50:00+01:00'), day: 25 },
	{ name: '10:15 on 27 October', at: NOW, day: 27, now: '10:15' }
];

const ZONES = [
	['Rome', 'Europe/Rome'],
	['New York', 'America/New_York'],
	['Tokyo', 'Asia/Tokyo']
] as const;

/** The date in a zone, for the failure message: where the app went wrong, if it did. */
const dateIn = (at: number, timeZone: string) => new Intl.DateTimeFormat('en-GB', { timeZone, dateStyle: 'medium', timeStyle: 'short' }).format(at);

area(() => {
	for (const [place, timeZone] of ZONES)
		scenario(`time in ${place}`, async (_t, c) => {
			const d = c.device;
			await apply(d, { timeZone });
			const problems: string[] = [];
			for (const moment of MOMENTS) {
				c.site.now = moment.at;
				const where = `${moment.name} Rome (${dateIn(moment.at, timeZone)} in ${place})`;
				try {
					await visit(d, c.site, 'calendar?view=week');
					await sought(d, { css: '[aria-current="date"]', text: String(moment.day) }, 10_000).catch(() => {
						throw Error(`the week does not mark the ${moment.day}th, Rome's day, as today`);
					});
					// The now-line lets presses through (pointer-events: none), so it is read, not sought.
					if (moment.now) {
						const line = `.now[aria-label$="${moment.now}"]`;
						await until(() => d.call('exists', [line], { again: true }), (e) => e, `the now-line at ${moment.now}`, 10_000).catch(() => {
							throw Error(`the now-line does not read ${moment.now}, Rome's time`);
						});
					}
					await audit(d, 'the week');
					for (const route of ['calendar?view=day', 'services/deadlines']) {
						await visit(d, c.site, route);
						await audit(d, route);
					}
				} catch (error) {
					if (fatal(error)) throw error;
					problems.push(`${where}: ${messageOf(error)}`);
				}
			}
			if (problems.length) throw Error(problems.join(' || '));
		}, { timeout: 20 * 60_000 });
});
