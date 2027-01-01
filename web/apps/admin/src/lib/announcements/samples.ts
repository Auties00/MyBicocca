import calendar from './calendar.webp';

const sorry = 'The timetable is not there. We told them, and look at it again tomorrow.';

/** Invented announcements for the previews: a title and its HTML. */
export const SAMPLES: readonly (readonly [title: string, html: string])[] = [
	['', ''],
	['EasyStaff is down', `<p>${sorry}</p>`],
	[
		'The exam session of January opens later than planned',
		'<p>It opens on <strong>12 January</strong> at <em>10:00</em>, for <u>all</u> courses.</p>' +
			'<h3>What you can do</h3><ol><li>Look at the dates</li><li>Fill in the questionnaires, or you can’t book</li></ol>' +
			`<img src="${calendar}" alt="The calendar with the new dates" width="824" height="1786">` +
			'<p>More on <a href="https://example.org/">our page</a>.</p><ul><li>One</li><li>Two</li></ul>' +
			`<p>${sorry}</p>`.repeat(6)
	]
];
