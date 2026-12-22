<script lang="ts">
	import { tick, untrack } from 'svelte';
	import IconCalendarBlank from '~icons/ph/calendar-blank';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import { reducedMotion } from '#lib/ui/media.ts';
	import Overlay from '#lib/ui/Overlay.svelte';
	import type { CalendarController, OverflowList } from '../controller.svelte.ts';
	import type { CalendarEvent } from '../model.ts';
	import AgendaRow from './AgendaRow.svelte';
	import EventDetail from './EventDetail.svelte';

	interface Props {
		ctl: CalendarController;
	}

	let { ctl }: Props = $props();

	const list = $derived(ctl.overflow);

	/* As the month's agenda: one row unfolded at a time, all folded again for each new list. */
	let expandedId = $derived.by<string | null>(() => {
		void list;
		return null;
	});
	let detailPage = $state<'event' | 'courses'>('event');

	async function toggle(event: CalendarEvent, row: HTMLElement) {
		detailPage = 'event';
		expandedId = expandedId === event.id ? null : event.id;
		if (expandedId !== event.id) return;
		/* Opened near the foot, it would unfold out of sight under the pinned action. */
		await tick();
		row.closest('li')?.scrollIntoView({
			block: 'nearest',
			behavior: reducedMotion.current ? 'auto' : 'smooth'
		});
	}

	/*
	 * Closed with its opener gone (the stack re-drawn meanwhile), the dialog's own return finds no
	 * one to focus: the focus goes to the "+N" showing the same pile, else to the grid's day or the
	 * timeline, never to the page.
	 */
	let shownList: OverflowList | null = null;
	$effect(() => {
		if (ctl.overflowOpen) {
			shownList = untrack(() => list);
			return;
		}
		const closed = shownList;
		shownList = null;
		if (!closed) return;
		let frame = requestAnimationFrame(() => {
			frame = requestAnimationFrame(() => refocus(closed));
		});
		return () => cancelAnimationFrame(frame);
	});

	function refocus(closed: OverflowList) {
		const active = document.activeElement;
		const kept =
			active instanceof HTMLElement &&
			active !== document.body &&
			active.isConnected &&
			active.getClientRects().length > 0 &&
			!active.closest('[inert], dialog:not([open])');
		if (kept) return;
		const first = closed.events[0]?.id;
		const selectors = [
			first ? `button.more[data-pile="${CSS.escape(first)}"]` : null,
			'[role="grid"] [tabindex="0"]',
			'[data-tab-scroll="calendar"]'
		];
		/* The first of them drawn and in reach that takes the focus. */
		for (const selector of selectors) {
			if (!selector) continue;
			for (const target of ctl.root?.querySelectorAll<HTMLElement>(selector) ?? []) {
				if (target.closest('[inert]') || target.getClientRects().length === 0) continue;
				target.focus({ preventScroll: true });
				if (document.activeElement === target) return;
			}
		}
	}
</script>

<!--
	The events behind a "+N" (a timeline's pile, or a month's busy day): a bottom sheet on phones, a
	dialog wider, headed by their count over the day and hours. The rows are the day's agenda rows,
	in time order, and unfold their event in place as the month's agenda does; focus returns to what
	opened the list as it closes.
-->
{#if list}
	<Overlay
		bind:open={ctl.overflowOpen}
		title={list.title}
		subtitle={list.subtitle}
		size="sm"
		footer={list.day ? footer : undefined}
	>
		<ul class="rows">
			{#each list.events as event (event.id)}
				<AgendaRow
					{event}
					today={ctl.today}
					minute={ctl.now.minutes}
					colors={ctl.data.colors}
					anchor={false}
					expandable
					open={expandedId === event.id}
					onactivate={toggle}
				>
					<EventDetail {event} courses={ctl.data.courses} bind:page={detailPage} dense inset />
				</AgendaRow>
			{/each}
		</ul>
	</Overlay>
{/if}

{#snippet footer()}
	<!-- Pinned under the list, as the event detail's primary action. -->
	<Button variant="solid" size="lg" icon={IconCalendarBlank} onclick={ctl.openListedDay}>
		{m.calendar_list_open_day()}
	</Button>
{/snippet}

<style>
	.rows {
		display: grid;
		gap: 2px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
</style>
