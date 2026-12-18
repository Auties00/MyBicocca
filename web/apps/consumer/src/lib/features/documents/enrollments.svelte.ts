import { createContext } from 'svelte';
import { resolve } from '$app/paths';
import type { ResolvedPathname } from '$app/types';
import { isOpen } from '#lib/data/account.ts';
import { today } from '#lib/data/clock.svelte.ts';
import { query } from '#lib/data/query.svelte.ts';
import { pageScope } from '#lib/features/careers/scope.svelte.ts';
import { renewalState, toEnrollments, type AnnualEnrollment } from './enrollments.ts';
import { annualEnrollmentQuery } from './queries.ts';

/** The career's enrolments, shared by the list and the year open beside it. */
export class Enrollments {
	readonly scope = $derived(pageScope());
	/** Closed: its enrolments stay to read, and there is nothing to renew. */
	readonly closed = $derived(this.scope !== undefined && !isOpen(this.scope.career.status));
	readonly query = query(() => this.scope && annualEnrollmentQuery(this.scope));
	readonly years: AnnualEnrollment[] = $derived(toEnrollments(this.query.data ?? []));
	readonly renewal = $derived(renewalState(this.years, today.current, !this.closed));
	readonly hrefs: ResolvedPathname[] = $derived(
		this.years.map((year) => enrollmentHref(year.academicYear))
	);

	find(academicYear: number): AnnualEnrollment | undefined {
		return this.years.find((year) => year.academicYear === academicYear);
	}
}

export const [useEnrollments, provideEnrollments] = createContext<Enrollments>();

export function enrollmentHref(academicYear: number): ResolvedPathname {
	return resolve('/(app)/services/enrollments/[year]', { year: String(academicYear) });
}
