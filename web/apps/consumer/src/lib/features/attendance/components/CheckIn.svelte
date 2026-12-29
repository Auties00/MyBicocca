<script lang="ts">
	import { tick } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import IconDotsNine from '~icons/ph/dots-nine';
	import IconLink from '~icons/ph/link';
	import IconScan from '~icons/ph/scan';
	import IconWifiSlash from '~icons/ph/wifi-slash';
	import { network } from '#lib/data/network.svelte.ts';
	import { openScope } from '#lib/features/careers/scope.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { canScanQr } from '#lib/qr/camera.ts';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import DetailHeader from '#lib/ui/DetailHeader.svelte';
	import IconChip from '#lib/ui/IconChip.svelte';
	import Spinner from '#lib/ui/Spinner.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import type { Icon } from '#lib/ui/types.ts';
	import type { CheckInFlow, CheckInSource } from '../checkInFlow.svelte.ts';
	import { checkInSubtitle } from '../labels.ts';
	import { looksLikeLink } from '../scan.ts';
	import { getAttendanceShell } from '../shell.ts';
	import CheckInResult from './CheckInResult.svelte';
	import CheckInScanner from './CheckInScanner.svelte';

	const shell = getAttendanceShell();
	const headingId = $props.id();

	let codeInput = $state<HTMLInputElement>();
	let linkInput = $state<HTMLInputElement>();
	let linkError = $state<string>();
	let canScan = $state(false);
	let scanning = $state(false);

	void canScanQr().then((supported) => (canScan = supported));

	const offline = $derived(!network.online);

	/*
	 * Arriving to check in, the student has the lesson code in front of them: its field takes the
	 * focus the shell gives the page's title. Beside the list the form is the page's default pane,
	 * and leaves focus be.
	 */
	afterNavigate(() => {
		if (
			page.route.id === '/(app)/services/attendance/check-in' &&
			shell.flow?.phase.name === 'form'
		) {
			codeInput?.focus({ preventScroll: true });
		}
	});

	function submit(flow: CheckInFlow, source: CheckInSource) {
		const scope = openScope();
		if (scope === undefined || offline) return;
		void flow.submit(scope, source);
	}

	/* A code typed in the link's field would go to EasyBadge as a lesson code: point to its form. */
	function submitLink(flow: CheckInFlow) {
		if (flow.link.trim() !== '' && !looksLikeLink(flow.link)) {
			linkError = m.attendance_link_not_a_link();
			linkInput?.focus();
			return;
		}
		submit(flow, 'link');
	}

	async function edit(flow: CheckInFlow, source: CheckInSource) {
		flow.edit();
		await tick();
		const input = source === 'code' ? codeInput : linkInput;
		input?.focus();
		input?.select();
	}

	/* The form stays for the next one, its first field ready. */
	async function done(flow: CheckInFlow) {
		flow.reset();
		await tick();
		codeInput?.focus();
	}

	function retry(flow: CheckInFlow) {
		if (flow.phase.name !== 'result') return;
		const { outcome, source } = flow.phase;
		if (outcome.kind === 'failed' && outcome.error !== undefined) submit(flow, source);
		else void edit(flow, source);
	}

	function focusOnShow(node: HTMLElement) {
		node.focus({ preventScroll: true });
	}
</script>

{#snippet method(icon: Icon, tone: 'accent' | 'info', title: string, caption: string, id: string)}
	<header class="method-head">
		<IconChip {icon} {tone} size="lg" />
		<div>
			<h3 {id} class="method-title">{title}</h3>
			<p>{caption}</p>
		</div>
	</header>
{/snippet}

{#snippet forms(flow: CheckInFlow)}
	{#if offline}
		<Banner tone="warning" icon={IconWifiSlash} message={m.common_offline_action()} role="status" />
	{/if}
	<div class="methods">
		<section class="method" aria-labelledby="{headingId}-lesson">
			{@render method(
				IconDotsNine,
				'accent',
				m.attendance_lesson(),
				m.attendance_classroom_presence(),
				`${headingId}-lesson`
			)}
			<form
				class="entry"
				onsubmit={(event) => {
					event.preventDefault();
					submit(flow, 'code');
				}}
			>
				<TextField
					label={m.attendance_lesson_code()}
					bind:value={flow.code}
					bind:input={codeInput}
					autocomplete="off"
					autocapitalize="characters"
					spellcheck={false}
					enterkeyhint="send"
				/>
				<Button
					type="submit"
					variant="solid"
					size="lg"
					full
					disabled={flow.code.trim() === '' || offline}
				>
					{m.attendance_record()}
				</Button>
			</form>
		</section>

		<section class="method" aria-labelledby="{headingId}-elearning">
			{@render method(
				IconLink,
				'info',
				m.attendance_link_label(),
				m.attendance_elearning_presence(),
				`${headingId}-elearning`
			)}
			{#if canScan}
				<Button
					variant="tonal"
					size="lg"
					full
					icon={IconScan}
					onclick={() => (scanning = true)}
					disabled={offline}
				>
					{m.attendance_scan_qr()}
				</Button>
			{/if}
			<form
				class="entry"
				onsubmit={(event) => {
					event.preventDefault();
					submitLink(flow);
				}}
			>
				<TextField
					label={m.attendance_link_label()}
					error={linkError}
					bind:value={flow.link}
					bind:input={linkInput}
					oninput={() => (linkError = undefined)}
					autocomplete="off"
					autocapitalize="off"
					spellcheck={false}
					inputmode="url"
					enterkeyhint="send"
				/>
				<Button
					type="submit"
					variant="tonal"
					size="lg"
					full
					disabled={flow.link.trim() === '' || offline}
				>
					{m.attendance_record()}
				</Button>
			</form>
		</section>
	</div>
{/snippet}

{#if shell.flow}
	{@const flow = shell.flow}
	<section class="check-in" aria-labelledby={headingId} {@attach flow.view}>
		<!-- Beside the list the check-in is the pane shown by default, with nothing to close. -->
		<DetailHeader
			id={headingId}
			title={m.attendance_check_in()}
			subtitle={checkInSubtitle(flow.phase)}
			closable={false}
		/>
		{#if flow.phase.name === 'form'}
			{@render forms(flow)}
		{:else if flow.phase.name === 'sending'}
			<!-- Focus waits here, where the outcome will appear. -->
			<div class="sending" role="status" tabindex="-1" {@attach focusOnShow}>
				<Spinner size={48} />
				<p class="sending-title">{m.attendance_recording()}</p>
			</div>
		{:else}
			<CheckInResult
				outcome={flow.phase.outcome}
				source={flow.phase.source}
				level={3}
				ondone={() => done(flow)}
				onretry={() => retry(flow)}
			/>
		{/if}
	</section>

	<CheckInScanner
		bind:open={scanning}
		onscan={(raw) => {
			flow.link = raw;
			linkError = undefined;
			submit(flow, 'scan');
		}}
		onmanual={() => requestAnimationFrame(() => linkInput?.focus())}
	/>
{/if}

<style>
	.check-in {
		display: grid;
		gap: var(--sp-5);
		container: check-in / inline-size;
	}

	.methods {
		display: grid;
		gap: var(--sp-4);
	}

	/* Side by side the two ways share one height, their buttons on one line at the foot. */
	@container check-in (width >= 640px) {
		.methods {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			align-items: stretch;
		}
	}

	.method {
		display: flex;
		flex-direction: column;
		gap: var(--sp-4);
		padding: var(--sp-5);
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--inner-light);
	}

	.method-head {
		display: flex;
		align-items: center;
		gap: var(--sp-3);
	}

	.method-title {
		margin: 0;
		font: var(--type-title-s);
		letter-spacing: var(--track-title-s);
	}

	.method-head p {
		margin: 2px 0 0;
		color: var(--text-muted);
		font: var(--type-meta);
		letter-spacing: var(--track-meta);
	}

	.entry {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: var(--sp-3);
	}

	.entry > :global(:last-child) {
		margin-block-start: auto;
	}

	.sending {
		display: grid;
		justify-items: center;
		gap: var(--sp-2);
		padding: var(--sp-9) var(--sp-5);
		border-radius: var(--r-xl);
		background: var(--surface);
		box-shadow: var(--elev-1), var(--inner-light);
		text-align: center;
		outline: none;
	}

	.sending-title {
		margin: var(--sp-3) 0 0;
		font: var(--type-title-s);
	}
</style>
