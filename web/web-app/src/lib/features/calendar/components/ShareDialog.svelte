<script lang="ts">
	import IconCopy from '~icons/ph/copy';
	import IconDownloadSimple from '~icons/ph/download-simple';
	import IconShareNetwork from '~icons/ph/share-network';
	import { untrack } from 'svelte';
	import { careerShortLabel } from '#lib/data/careers.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { programmeTitle } from '#lib/features/calendars/labels.ts';
	import type { CalendarsManager } from '#lib/features/calendars/manager.svelte.ts';
	import { CalendarShare, careerCalendar } from '#lib/features/calendars/share.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import QrCode from '#lib/qr/QrCode.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Checkbox from '#lib/ui/Checkbox.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Overlay from '#lib/ui/Overlay.svelte';
	import Spinner from '#lib/ui/Spinner.svelte';
	import Switch from '#lib/ui/Switch.svelte';
	import { download } from '#lib/ui/files.ts';
	import { compact } from '#lib/ui/media.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';

	interface Props {
		manager: CalendarsManager;
	}

	let { manager }: Props = $props();

	let share = $state.raw<CalendarShare | null>(null);
	/** Phones choose first, then show the code on a screen of its own. */
	let step = $state<'choose' | 'code'>('choose');
	let qr = $state<HTMLElement>();

	$effect(() => {
		const source = manager.share;
		const scope = session.current;
		if (!manager.sharing || !source || !scope) return;
		untrack(() => {
			step = 'choose';
			share = new CalendarShare(source, async () => {
				if (source.kind === 'calendar') return source.calendar;
				const career = scope.account.careers.find((item) => item.id === source.careerId);
				if (!career) throw new Error('No such career');
				return careerCalendar(scope, career);
			});
		});
	});

	const name = $derived.by(() => {
		const source = manager.share;
		const careers = session.current?.account.careers ?? [];
		if (!source) return '';
		if (source.kind === 'calendar') return source.calendar.name;
		const career = careers.find((item) => item.id === source.careerId);
		return career ? careerShortLabel(career, careers) : '';
	});

	const split = $derived(!compact.current);
	const summary = $derived(
		share
			? m.calendars_share_summary({
					what: share.exams ? m.calendars_share_lessons_exams() : m.calendars_share_lessons(),
					count: share.chosen.length
				})
			: ''
	);
	const canShare = $derived(typeof navigator !== 'undefined' && 'share' in navigator);

	async function copy() {
		if (!share?.link) return;
		try {
			await navigator.clipboard.writeText(share.link);
			toast.success(m.calendars_share_copied());
		} catch {
			toast.error(m.calendars_share_copy_failed());
		}
	}

	async function send() {
		if (!share?.link) return;
		try {
			await navigator.share({ title: name, url: share.link });
		} catch {
			/* The user closed the share sheet. */
		}
	}

	function saveQr() {
		const svg = qr?.querySelector('svg');
		if (!svg) return;
		download(
			new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }),
			`${name || 'MyBicocca'}.svg`
		);
	}

	const subtitle = $derived(
		split
			? manager.share?.kind === 'career'
				? m.calendars_share_from_account({ name: session.current?.account.displayName ?? '' })
				: manager.share?.kind === 'calendar' && manager.share.calendar.programName
					? programmeTitle(manager.share.calendar.programName)
					: undefined
			: step === 'choose'
				? m.calendars_share_step_choose()
				: m.calendars_share_step_code()
	);
</script>

{#snippet choices(current: CalendarShare)}
	{#snippet lessons()}
		<Switch checked disabled />
	{/snippet}
	{#snippet exams()}
		<Switch
			checked={current.exams}
			onchange={(event) => (current.exams = event.currentTarget.checked)}
		/>
	{/snippet}
	<div class="choices">
		<ListGroup title={m.calendars_share_what()} size="sm" level={3}>
			<ListRow
				title={m.calendars_share_lessons_row()}
				description={m.calendars_share_lessons_description()}
				control={lessons}
			/>
			<ListRow
				title={m.calendars_exam_dates()}
				description={m.calendars_share_exams_description()}
				control={exams}
			/>
		</ListGroup>
		<ListGroup
			title={m.calendars_share_courses({
				chosen: current.chosen.length,
				total: current.courses.length
			})}
			size="sm"
			level={3}
		>
			{#snippet actions()}
				<Button variant="ghost" size="sm" onclick={current.toggleAll}>
					{current.chosen.length === current.courses.length
						? m.calendars_share_none()
						: m.calendars_share_all()}
				</Button>
			{/snippet}
			{#each current.courses as course (course.adCod)}
				{#snippet check()}
					<Checkbox
						checked={current.isChosen(course.adCod)}
						onchange={(event) => current.toggle(course.adCod, event.currentTarget.checked)}
					/>
				{/snippet}
				<ListRow title={course.name} control={check} controlStart lines={1} />
			{:else}
				<ListRow title={m.calendars_share_no_courses()} muted />
			{/each}
		</ListGroup>
	</div>
{/snippet}

{#snippet code(current: CalendarShare)}
	<div class="code" bind:this={qr}>
		{#if current.link}
			<QrCode
				text={current.link}
				label={m.calendars_share_qr_label({ name })}
				size={split ? 208 : 260}
			/>
		{:else}
			<div class="qr-empty" aria-hidden="true"></div>
		{/if}
		<p class="summary">{summary}</p>
		<div class="link">
			<span class="url" translate="no">{current.link ?? '…'}</span>
			<IconButton
				icon={IconCopy}
				label={m.calendars_share_copy()}
				size="sm"
				disabled={!current.link}
				onclick={copy}
			/>
		</div>
		<Button
			variant="outline"
			size="sm"
			icon={IconDownloadSimple}
			disabled={!current.link}
			onclick={saveQr}
		>
			{m.calendars_share_save_qr()}
		</Button>
		{#if !split}<p class="note centred">{m.calendars_share_note()}</p>{/if}
	</div>
{/snippet}

<Overlay
	bind:open={manager.sharing}
	title={m.calendars_share_title({ name })}
	{subtitle}
	size={split ? 'lg' : 'md'}
	onback={!split && step === 'code' ? () => (step = 'choose') : undefined}
>
	{#if manager.sharing && share}
		{#if share.failed}
			<ErrorState title={m.calendars_share_failed()} message={m.calendars_share_failed_body()} />
		{:else if share.calendar === null}
			<p class="loading" role="status"><Spinner size={16} />{m.common_loading()}</p>
		{:else if split}
			<div class="split">
				{@render choices(share)}
				{@render code(share)}
			</div>
		{:else if step === 'choose'}
			{@render choices(share)}
		{:else}
			{@render code(share)}
		{/if}
	{/if}
	{#snippet footer()}
		{#if split || step === 'code'}
			{#if split}<p class="note">{m.calendars_share_note()}</p>{/if}
			{#if !split && canShare}
				<Button
					variant="tonal"
					icon={IconShareNetwork}
					disabled={!share?.link}
					onclick={() => void send()}
				>
					{m.calendars_share_send()}
				</Button>
			{/if}
			<Button variant="solid" icon={IconCopy} disabled={!share?.link} onclick={() => void copy()}>
				{m.calendars_share_copy()}
			</Button>
		{:else}
			<p class="note">{m.calendars_share_note_choose()}</p>
			<Button variant="solid" disabled={!share?.shared} onclick={() => (step = 'code')}>
				{m.calendars_share_next()}
			</Button>
		{/if}
	{/snippet}
</Overlay>

<style>
	.split {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 232px;
		gap: var(--sp-6);
		align-items: start;
	}

	.choices {
		display: grid;
		gap: var(--sp-5);
	}

	.code {
		display: grid;
		justify-items: center;
		gap: 12px;
		position: sticky;
		inset-block-start: 0;
	}

	.split .code {
		justify-items: start;
	}

	.qr-empty {
		inline-size: 208px;
		block-size: 208px;
		border-radius: var(--r-sm);
		background: var(--surface-sunken, var(--bg));
	}

	.summary {
		color: var(--text-muted);
		font: var(--type-meta);
		text-align: center;
		text-wrap: pretty;
	}

	.split .summary {
		text-align: start;
	}

	.link {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 4px;
		inline-size: 100%;
		padding: 4px 4px 4px 12px;
		border: 1px solid var(--hairline);
		border-radius: var(--r-xs);
		background: var(--surface);
	}

	.url {
		overflow: hidden;
		color: var(--text-muted);
		font: var(--type-meta);
		font-family: var(--font-mono, monospace);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.note {
		flex: 1;
		color: var(--text-muted);
		font: var(--type-meta);
		text-wrap: pretty;
	}

	.centred {
		text-align: center;
	}

	.loading {
		display: flex;
		align-items: center;
		gap: 8px;
		color: var(--text-muted);
		font: var(--type-meta);
	}
</style>
