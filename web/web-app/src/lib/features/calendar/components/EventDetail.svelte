<script lang="ts">
	import type { MoodleEnrolledCourse } from '@mybicocca/data-api/elearning';
	import IconArmchair from '~icons/ph/armchair';
	import IconBookOpen from '~icons/ph/book-open';
	import IconCalendarBlank from '~icons/ph/calendar-blank';
	import IconCalendarX from '~icons/ph/calendar-x';
	import IconCaretRight from '~icons/ph/caret-right';
	import IconClock from '~icons/ph/clock';
	import IconCopy from '~icons/ph/copy';
	import IconDotsThreeVertical from '~icons/ph/dots-three-vertical';
	import IconExport from '~icons/ph/export';
	import IconEyeSlash from '~icons/ph/eye-slash';
	import IconGraduationCap from '~icons/ph/graduation-cap';
	import IconMapPin from '~icons/ph/map-pin';
	import IconLink from '~icons/ph/link';
	import IconNavigationArrow from '~icons/ph/navigation-arrow';
	import IconNote from '~icons/ph/note';
	import IconPencilSimple from '~icons/ph/pencil-simple';
	import IconTicket from '~icons/ph/ticket';
	import IconTrash from '~icons/ph/trash';
	import IconUser from '~icons/ph/user';
	import IconUsers from '~icons/ph/users';
	import { query } from '#lib/data/query.svelte.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { eventActions } from '#lib/features/calendars/events.svelte.ts';
	import { calendarsStore } from '#lib/features/calendars/store.svelte.ts';
	import { enrolledCountQuery } from '#lib/features/exams/queries.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import IconChip from '#lib/ui/IconChip.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Menu, { type MenuEntry } from '#lib/ui/Menu.svelte';
	import type { ResolvedPathname } from '$app/types';
	import type { Href, Icon } from '#lib/ui/types.ts';
	import { EventCourses } from '../eventCourses.svelte.ts';
	import { dayMonth, detailTime, displayTitle, personName } from '../format.ts';
	import { campusMapLink, links, mapsLink, placeSearchLink } from '../links.ts';
	import { calendarIdOf, locationLine, type CalendarEvent } from '../model.ts';

	interface Props {
		event: CalendarEvent;
		/** The e-learning courses, for "Open course"; undefined while they load. */
		courses: readonly MoodleEnrolledCourse[] | undefined;
		/** The course picker replaces the details when a course has several e-learning courses. */
		page: 'event' | 'courses';
		/** Smaller actions, for the popover. */
		dense?: boolean;
		/** On a sunken surface (an unfolded agenda row): the rows step up a tone. */
		inset?: boolean;
	}

	let { event, courses, page = $bindable(), dense = false, inset = false }: Props = $props();

	interface Row {
		icon: Icon;
		label: string;
		value: string;
		/** The row opens this page: the place on the campus map. */
		href?: ResolvedPathname;
	}

	interface Action {
		label: string;
		icon: Icon;
		href?: Href;
		onclick?: () => void;
	}

	/* The e-learning courses of the event's course, found by its code in Moodle's shortnames. */
	const eventCourses = new EventCourses(() => event);
	const editions = $derived(eventCourses.list);

	const store = $derived(session.current && calendarsStore(session.current.account.id));
	/* Opened from a link or from search: the calendar it belongs to is hidden. */
	const hidden = $derived(store ? !store.settingsOf(calendarIdOf(event)).visible : false);

	function show() {
		void store?.updateSettings([calendarIdOf(event)], { visible: true });
	}

	/* The seat count is a slow Esse3 call: made only for an exam on screen. */
	const enrolled = query(() => {
		const scope = session.current;
		if (!scope || event.source !== 'exam' || event.bookingPosition === null) return undefined;
		const [courseOfStudyId, activityId, callId] = event.id.split('_').slice(1).map(Number);
		return enrolledCountQuery(scope, { courseOfStudyId, activityId, callId });
	});

	const rows: Row[] = $derived.by(() => {
		const list: Row[] = [
			{ icon: IconClock, label: m.calendar_detail_time(), value: detailTime(event) }
		];
		const place = locationLine(event);
		if (place) {
			list.push({
				icon: IconMapPin,
				label: m.calendar_detail_location(),
				value: place,
				href: campusMapLink(event.location) ?? undefined
			});
		}
		if (event.source === 'lesson' && event.teachers.length > 0) {
			list.push({
				icon: event.teachers.length > 1 ? IconUsers : IconUser,
				label:
					event.teachers.length > 1 ? m.calendar_detail_teachers() : m.calendar_detail_teacher(),
				value: event.teachers.map(personName).join(', ')
			});
		}
		if (event.source === 'exam') {
			const booking = bookingLine(event.bookingPosition, enrolled.data ?? null, event.bookedAt);
			if (booking)
				list.push({ icon: IconTicket, label: m.calendar_detail_booking(), value: booking });
			if (event.cancellableUntil) {
				list.push({
					icon: IconCalendarX,
					label: m.calendar_detail_cancellable(),
					value: m.calendar_detail_cancellable_until({ date: dayMonth(event.cancellableUntil) })
				});
			}
		}
		if (event.source === 'library' && event.seatName) {
			list.push({ icon: IconArmchair, label: m.calendar_detail_seat(), value: event.seatName });
		}
		if (event.source === 'deadline') {
			const course = courses?.find((entry) => entry.id === event.courseId);
			const name = course?.displayName?.trim() || course?.fullName;
			if (name) {
				list.push({ icon: IconGraduationCap, label: m.calendar_detail_course(), value: name });
			}
		}
		if (event.source === 'user') {
			if (event.courseName) {
				list.push({
					icon: IconGraduationCap,
					label: m.calendar_detail_course(),
					value: displayTitle({ title: event.courseName })
				});
			}
			list.push({
				icon: IconCalendarBlank,
				label: m.calendar_detail_calendar(),
				value: event.calendarName
			});
			if (event.notes) {
				list.push({ icon: IconNote, label: m.calendar_detail_notes(), value: event.notes });
			}
		}
		return list;
	});

	/** "Posizione 12 di 96 · prenotato il 18 ottobre", first letter capitalized. */
	function bookingLine(position: number | null, total: number | null, bookedAt: string | null) {
		const parts: string[] = [];
		if (position !== null) {
			parts.push(
				total !== null && total >= position
					? m.calendar_detail_position_of_total({ position, total })
					: m.calendar_detail_position({ position })
			);
		}
		if (bookedAt) parts.push(m.calendar_detail_booked_on({ date: dayMonth(bookedAt) }));
		const line = parts.join(' · ');
		return line ? line.charAt(0).toLocaleUpperCase() + line.slice(1) : null;
	}

	const openCourse: Action | null = $derived.by(() => {
		if (editions.length === 0) return null;
		if (editions.length === 1) {
			return {
				label: m.calendar_action_open_course(),
				icon: IconGraduationCap,
				href: links.course(editions[0].id)
			};
		}
		return {
			label: m.calendar_action_open_course(),
			icon: IconGraduationCap,
			onclick: () => (page = 'courses')
		};
	});

	const maps: Action | null = $derived.by(() => {
		const href =
			event.source === 'user'
				? event.location?.building && placeSearchLink(event.location.building)
				: mapsLink(event.location);
		return href ? { label: m.calendar_action_maps(), icon: IconNavigationArrow, href } : null;
	});

	/* The user's link, when it is one a browser opens. */
	const link: Action | null = $derived.by(() => {
		if (event.source !== 'user' || !event.url || !/^https?:\/\//i.test(event.url)) return null;
		return { label: m.calendar_action_open_link(), icon: IconLink, href: event.url as Href };
	});

	/* The calendar's editing, where events can be edited: not in the sign-in preview. */
	const manage = eventActions();
	const offered = $derived([maps, link, openCourse].filter((action) => action !== null));
	const edit: Action | null = $derived(
		event.source === 'user' && manage?.canEdit(event)
			? {
					label: m.calendars_edit(),
					icon: IconPencilSimple,
					onclick: () => {
						if (event.source === 'user') manage.edit(event);
					}
				}
			: null
	);

	/** The one or two actions: [secondary, primary]. */
	const actions: [Action | null, Action | null] = $derived.by(() => {
		switch (event.source) {
			case 'lesson':
				return openCourse ? [maps, openCourse] : [null, maps];
			case 'exam':
				return [
					openCourse,
					{ label: m.calendar_action_go_to_booking(), icon: IconTicket, href: links.exam(event) }
				];
			case 'library':
				return [
					null,
					{ label: m.calendar_action_go_to_booking(), icon: IconTicket, href: links.library() }
				];
			case 'appointment':
				return [
					maps,
					{ label: m.calendar_action_go_to_booking(), icon: IconTicket, href: links.appointments() }
				];
			case 'deadline':
				return [
					null,
					{
						label: m.calendar_action_open_assignment(),
						icon: IconBookOpen,
						href: links.assignment(event.courseId, event.assignmentId)
					}
				];
			case 'user': {
				if (edit) return [offered.at(-1) ?? null, edit];
				return [offered.at(-2) ?? null, offered.at(-1) ?? null];
			}
		}
	});

	/* The user's events keep the rest under a menu: the actions with no room, then their own. */
	const more: MenuEntry[] = $derived.by(() => {
		if (event.source !== 'user' || !manage) return [];
		const user = event;
		const entries: MenuEntry[] = offered
			.filter((action) => !actions.includes(action))
			.map((action) => ({
				label: action.label,
				icon: action.icon,
				href: action.href,
				onselect: action.onclick
			}));
		entries.push(
			{
				label: m.calendars_event_duplicate(),
				icon: IconCopy,
				onselect: () => manage.duplicate(user)
			},
			{
				label: m.calendars_event_export(),
				icon: IconExport,
				onselect: () => manage.exportIcs(user)
			}
		);
		if (edit) {
			entries.push(
				{ separator: true },
				{
					label: m.calendars_delete(),
					icon: IconTrash,
					tone: 'danger',
					onselect: () => manage.askDelete(user)
				}
			);
		}
		return entries;
	});
</script>

{#if page === 'courses'}
	<ListGroup label={m.calendar_course_picker_title()}>
		{#each editions as edition (edition.id)}
			<ListRow
				title={edition.label}
				description={edition.name}
				meta={edition.hidden ? m.calendar_course_picker_hidden() : undefined}
				icon={IconBookOpen}
				href={links.course(edition.id)}
				lines={1}
			/>
		{/each}
	</ListGroup>
{:else}
	<div class={['detail', { inset }]}>
		{#if hidden}
			<Banner tone="neutral" icon={IconEyeSlash} message={m.calendar_detail_hidden()}>
				{#snippet actions()}
					<Button variant="ghost" size="sm" onclick={show}>{m.calendar_detail_show()}</Button>
				{/snippet}
			</Banner>
		{/if}
		<ul class="rows" role="list">
			{#each rows as row (row.label)}
				<li class="row">
					{#if row.href}
						<a class="link" href={row.href}>
							<IconChip icon={row.icon} size={dense ? 'sm' : 'md'} />
							<span class="text">
								<span class="label">{row.label}</span>
								<span class="value">{row.value}</span>
								<span class="sr-only">, {m.calendar_show_on_map()}</span>
							</span>
							<IconCaretRight class="go" aria-hidden="true" />
						</a>
					{:else}
						<IconChip icon={row.icon} size={dense ? 'sm' : 'md'} />
						<p class="text">
							<span class="label">{row.label}</span>
							<span class="value">{row.value}</span>
						</p>
					{/if}
				</li>
			{/each}
		</ul>
		{#if actions[0] || actions[1] || more.length > 0}
			<div class="foot">
				<div class={['actions', { dense }]}>
					{#each actions as action, index (index)}
						{#if action}
							<Button
								variant={index === 1 ? 'solid' : 'tonal'}
								size={dense ? 'md' : 'lg'}
								icon={action.icon}
								href={action.href}
								onclick={action.onclick}
								full
							>
								{action.label}
							</Button>
						{/if}
					{/each}
				</div>
				{#if more.length > 0}
					<Menu items={more} label={m.calendars_event_more()} placement="top-end">
						{#snippet trigger(props)}
							<IconButton
								{...props}
								icon={IconDotsThreeVertical}
								label={m.calendars_event_more()}
								variant="tonal"
								size={dense ? 'md' : 'lg'}
							/>
						{/snippet}
					</Menu>
				{/if}
			</div>
		{/if}
	</div>
{/if}

<style>
	.detail {
		display: grid;
		gap: var(--sp-5);
	}

	.rows {
		display: grid;
		gap: 2px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	/* Rows sit a step above the sheet in both themes; their icon tiles a step above the rows. */
	.row {
		--row-bg: light-dark(var(--g3), var(--g4));
		--tile-bg: light-dark(var(--surface-raised), var(--g6));
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 12px 14px;
		border-radius: var(--r-2xs);
		background: var(--row-bg);
	}

	.row:has(.link) {
		padding: 0;
	}

	.row :global(.chip.neutral) {
		--chip-bg: var(--tile-bg);
	}

	.row:first-child {
		border-start-start-radius: var(--tile-radius, var(--r-lg));
		border-start-end-radius: var(--tile-radius, var(--r-lg));
	}

	.row:last-child {
		border-end-start-radius: var(--tile-radius, var(--r-lg));
		border-end-end-radius: var(--tile-radius, var(--r-lg));
	}

	.inset .row {
		--row-bg: light-dark(var(--surface), var(--g4));
		--tile-bg: light-dark(var(--g3), var(--g6));
	}

	.link {
		display: flex;
		flex: 1;
		align-items: center;
		gap: 14px;
		min-inline-size: 0;
		padding: 12px 14px;
		border-radius: inherit;
		color: inherit;
		text-decoration: none;
	}

	@media (hover: hover) {
		.link:hover {
			background: var(--state-hover);
		}
	}

	.link:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: -2px;
	}

	.link .text {
		flex: 1;
	}

	.link :global(.go) {
		flex: none;
		inline-size: 18px;
		block-size: 18px;
		color: var(--text-muted);
	}

	.text {
		display: grid;
		gap: 2px;
		min-inline-size: 0;
	}

	.label {
		color: var(--text-muted);
		font: var(--type-overline);
		font-size: 0.6875rem;
		letter-spacing: var(--track-overline);
		text-transform: uppercase;
	}

	.value {
		font: var(--type-body);
		overflow-wrap: anywhere;
	}

	/* The menu of the user's events sits after the main action, on the actions' last row. */
	.foot {
		display: flex;
		align-items: flex-end;
		gap: 6px;
	}

	/* Side by side while each keeps room to read, one under the other when the panel is narrow. */
	.actions {
		--action-min: 10.5rem;
		flex: 1;
		min-inline-size: 0;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, var(--action-min)), 1fr));
		gap: 6px;
	}

	.actions.dense {
		--action-min: 8rem;
	}
</style>
