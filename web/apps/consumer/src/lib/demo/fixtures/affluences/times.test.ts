import { decodeAffluencesMyReservation } from '@mybicocca/data-api/affluences';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { days, isoDate } from '../../dates.ts';

afterEach(() => vi.unstubAllEnvs());

describe.each(['America/New_York', 'Asia/Tokyo', 'Europe/Rome'])(
	'the demo library in %s',
	(zone) => {
		it("keeps Rome's hours", async () => {
			vi.stubEnv('TZ', zone);
			expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone);
			vi.resetModules();
			const { demoTransport } = await import('../../transport.ts');
			const { demoReservations } = await import('./account.ts');
			const { toReservation } = await import('#lib/features/library/model.ts');
			const own = () =>
				demoReservations().map((one) => toReservation(decodeAffluencesMyReservation(one)!));
			expect(own().find((one) => one?.id === 9002)).toMatchObject({
				start: days(1, 9),
				end: days(1, 13)
			});

			const send = demoTransport.fetch();
			const SITE = 'https://reservation.affluences.com/api';
			const date = isoDate(days(7));
			let booked = 0;
			for (let seat = 1; !booked && seat < 40; seat++) {
				const answer = await send(`${SITE}/reserve/${519_000 + seat}`, {
					method: 'POST',
					headers: { authorization: 'Bearer demo-x' },
					body: JSON.stringify({
						email: 'a@example.org',
						date,
						start_time: '09:00',
						end_time: '10:00',
						note: 'x'
					})
				});
				if (answer.ok)
					booked = ((await answer.json()) as { reservation_id: number }).reservation_id;
			}
			expect(own().find((one) => one?.id === booked)).toMatchObject({
				start: days(7, 9),
				end: days(7, 10)
			});
		});
	}
);
