import { resolve } from '$app/paths';
import type { ResolvedPathname } from '$app/types';
import { CAREER_PARAM } from '#lib/data/careerInView.svelte.ts';
import { callSlug } from '#lib/features/exams/model.ts';
import { invoiceHref } from '#lib/features/payments/format.ts';
import { resultHref } from '#lib/features/results/format.ts';
import type { Deadline, DeadlineCareer } from './deadlines.ts';

/** A link that names the career it opens in (`?carriera=`); unchanged without one. */
export function inCareer(
	href: ResolvedPathname,
	career: Pick<DeadlineCareer, 'param'> | undefined
): ResolvedPathname {
	if (career === undefined) return href;
	const [path, query] = href.split('?');
	const params = new URLSearchParams(query);
	params.set(CAREER_PARAM, career.param);
	return `${path}?${params}` as ResolvedPathname;
}

/**
 * Where the deadline is acted on: the result to accept or reject, the invoice to pay, the booked
 * exam's own page, or the booking page opened on the call that closes; in the deadline's career.
 */
export function deadlineHref(item: Deadline): ResolvedPathname {
	return inCareer(target(item), item.career);
}

function target(item: Deadline): ResolvedPathname {
	switch (item.source) {
		case 'result':
			return resultHref(String(item.applicationListId));
		case 'fee':
			return invoiceHref(item.invoiceId);
		case 'exam':
			return resolve(`services/exams/${callSlug(item.key)}`);
		case 'booking': {
			const params = new URLSearchParams({ call: callSlug(item.key) });
			const course = item.code ?? item.title;
			if (course !== null) params.set('course', course);
			return resolve(`services/exams/book?${params}`);
		}
	}
}
