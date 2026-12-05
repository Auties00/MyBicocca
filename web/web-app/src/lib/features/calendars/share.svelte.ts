/* eslint-disable svelte/prefer-svelte-reactivity -- the set of courses left out is replaced whole, never changed in place */
import { academicYear } from '#lib/data/academicYear.ts';
import type { Career } from '#lib/data/account.ts';
import { careerShortLabel } from '#lib/data/careers.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { courseName } from '#lib/features/courseSelection/labels.ts';
import {
	activeSelection,
	fetchQuery,
	planCoursesQuery,
	selectedEditions
} from '#lib/features/courseSelection/queries.ts';
import { careerScope } from './feeds.ts';
import { encodeFolderLink, type FolderCourse, type SharedFolder } from './link.ts';
import type { ShareSource } from './manager.svelte.ts';

/**
 * What a career shares: the courses it follows in the calendar, with their split, and the units
 * that lead to the host of a shared course. Nothing of the student: no ids, bookings or grades.
 */
export async function careerFolder(scope: SessionScope, career: Career): Promise<SharedFolder> {
	const inCareer = careerScope(scope, career);
	const year = academicYear();
	const [plan, selection] = await Promise.all([
		fetchQuery(planCoursesQuery(inCareer)).catch(() => []),
		activeSelection(inCareer)
	]);
	const editions = await selectedEditions(inCareer, selection, year).catch(() => []);
	const programme = career.easyStaffProgramCode ?? '';
	const courses = editions.map(({ saved, course, partitions }): FolderCourse => {
		const planned = plan.find((item) => item.code === saved.adCod);
		const programCode = saved.added?.programCode ?? course.programCode ?? null;
		return {
			adCod: saved.adCod,
			name: courseName(saved.added?.name ?? planned?.name ?? course.name),
			offerYear: year,
			courseYear: planned?.courseYear ?? course.courseYear ?? 0,
			programCode: programCode === programme ? null : programCode,
			stream: saved.stream ?? null,
			exerciseGroup: saved.exerciseGroup ?? null,
			labGroup: saved.labGroup ?? null,
			unitIds: [
				...new Set(
					partitions.filter((partition) => partition.hosts.length > 0).map(({ unitId }) => unitId)
				)
			]
		};
	});
	return {
		name: careerShortLabel(career, scope.account.careers),
		academicYear: year,
		programCode: programme,
		include: { lessons: true, exams: true },
		courses
	};
}

/**
 * The share dialog's state: what is shared, which of its courses go in and whether the exam
 * dates do, and the link that carries the choice, made again at every change.
 */
export class FolderShare {
	readonly source: ShareSource;
	folder = $state.raw<SharedFolder | null>(null);
	failed = $state(false);
	/** The courses left out, by `adCod`: every course goes in until the sharer unticks it. */
	#left = $state.raw<ReadonlySet<string>>(new Set());
	exams = $state(true);
	link = $state<string | null>(null);

	readonly courses: FolderCourse[] = $derived(this.folder?.courses ?? []);
	readonly chosen: FolderCourse[] = $derived(
		this.courses.filter((course) => !this.#left.has(course.adCod))
	);
	/** What the link carries, with exam dates only where the folder has them to give. */
	readonly shared: SharedFolder | null = $derived.by(() => {
		const folder = this.folder;
		if (!folder || this.chosen.length === 0) return null;
		return {
			...folder,
			include: { lessons: true, exams: this.exams },
			courses: this.chosen
		};
	});

	constructor(source: ShareSource, load: () => Promise<SharedFolder>) {
		this.source = source;
		load().then(
			(folder) => {
				this.folder = folder;
				this.exams = folder.include.exams || source.kind === 'career';
			},
			() => (this.failed = true)
		);
		$effect(() => {
			const shared = this.shared;
			if (!shared) {
				this.link = null;
				return;
			}
			let current = true;
			void encodeFolderLink(shared).then((link) => {
				if (current) this.link = link;
			});
			return () => {
				current = false;
			};
		});
	}

	isChosen(adCod: string): boolean {
		return !this.#left.has(adCod);
	}

	toggle = (adCod: string, on: boolean): void => {
		const left = new Set(this.#left);
		if (on) left.delete(adCod);
		else left.add(adCod);
		this.#left = left;
	};

	/** Ticks every course, or none when all are. */
	toggleAll = (): void => {
		this.#left =
			this.#left.size === 0 ? new Set(this.courses.map((course) => course.adCod)) : new Set();
	};
}
