<script lang="ts">
	import { tick } from 'svelte';
	import { beforeNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import IconDotsNine from '~icons/ph/dots-nine';
	import IconLink from '~icons/ph/link';
	import IconScan from '~icons/ph/scan';
	import IconWifiSlash from '~icons/ph/wifi-slash';
	import { network } from '#lib/data/network.svelte.ts';
	import { openScope } from '#lib/features/careers/scope.svelte.ts';
	import { overList } from '#lib/features/services/overList.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { canScanQr } from '#lib/qr/camera.ts';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Overlay from '#lib/ui/Overlay.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import { announce, type CheckInFlow, type CheckInSource } from '../checkInFlow.svelte.ts';
	import { outcomeView } from '../labels.ts';
	import type { CheckInOutcome } from '../outcome.ts';
	import { looksLikeLink } from '../scan.ts';
	import CheckInResult from './CheckInResult.svelte';
	import CheckInScanner from './CheckInScanner.svelte';

	interface Props {
		open: boolean;
		flow: CheckInFlow;
	}

	let { open, flow }: Props = $props();

	const list = overList(
		() => resolve('services/attendance'),
		() => open
	);

	let input = $state<HTMLInputElement>();
	let linkError = $state<string>();
	let canScan = $state(false);
	let scanning = $state(false);
	/* The code is on the board of nearly every lesson: its field is there first. */
	let way = $state<'code' | 'link'>('code');
	/* Opened from the list, the field is ready to type in; from a link, no keyboard comes up by itself. */
	let ready = $state(false);

	void canScanQr().then((supported) => (canScan = supported));
	beforeNavigate(() => {
		ready = true;
	});

	const offline = $derived(!network.online);
	const sending = $derived(flow.phase.name === 'sending' ? flow.phase.source : undefined);
	const outcome = $derived(flow.phase.name === 'result' ? flow.phase.outcome : undefined);
	/* A refusal stands over the form, which keeps what was typed. */
	const refusal = $derived(outcome && !done(outcome) ? outcomeView(outcome) : undefined);
	/* Sent from this sheet: recorded, it closes. One recorded meanwhile is shown to who comes back for it. */
	let own = $state(false);

	function done({ kind }: CheckInOutcome): boolean {
		return kind === 'recorded' || kind === 'already-recorded';
	}

	async function submit(source: CheckInSource) {
		const scope = openScope();
		if (scope === undefined || offline) return;
		own = true;
		await flow.submit(scope, source);
		if (outcome && open && done(outcome) && flow.noticed()) {
			announce(outcome, false);
			list.close();
			flow.reset();
		}
		own = false;
	}

	function send(event: SubmitEvent) {
		event.preventDefault();
		if (way === 'code') return void submit('code');
		/* A code typed as a link would go to EasyBadge as a lesson's. */
		if (!looksLikeLink(flow.link)) {
			linkError = m.attendance_link_not_a_link();
			input?.focus();
			return;
		}
		void submit('link');
	}

	async function change(next: 'code' | 'link') {
		way = next;
		linkError = undefined;
		flow.edit();
		await tick();
		input?.focus();
	}

	const typed = $derived((way === 'code' ? flow.code : flow.link).trim() !== '');
</script>

<Overlay {open} title={m.attendance_check_in()} size="sm" onlyWhileShown onclose={list.close}>
	<div class="ways" {@attach flow.view}>
		{#if outcome && done(outcome) && !own}
			<CheckInResult
				{outcome}
				source="code"
				level={3}
				ondone={() => {
					list.close();
					flow.reset();
				}}
				onretry={() => flow.edit()}
			/>
		{/if}
		{#if offline}
			<Banner
				tone="warning"
				icon={IconWifiSlash}
				message={m.common_offline_action()}
				role="status"
			/>
		{:else if refusal}
			<Banner
				tone={refusal.tone}
				icon={refusal.icon}
				title={refusal.title}
				message={refusal.detail}
				role="alert"
			/>
		{/if}
		<form onsubmit={send}>
			{#key way}
				<TextField
					label={way === 'code' ? m.attendance_lesson_code() : m.attendance_link_label()}
					bind:value={
						() => (way === 'code' ? flow.code : flow.link),
						(value) => {
							if (way === 'code') flow.code = value;
							else flow.link = value;
						}
					}
					bind:input
					error={linkError}
					oninput={() => (linkError = undefined)}
					data-autofocus={ready ? '' : undefined}
					autocomplete="off"
					autocapitalize={way === 'code' ? 'characters' : 'off'}
					spellcheck={false}
					inputmode={way === 'code' ? 'text' : 'url'}
					enterkeyhint="send"
				/>
			{/key}
			<Button
				type="submit"
				variant="solid"
				size="lg"
				full
				loading={sending === way}
				disabled={!typed || offline || sending !== undefined}
			>
				{m.attendance_record()}
			</Button>
		</form>
		<div class="others">
			{#if canScan}
				<Button
					variant="tonal"
					icon={IconScan}
					loading={sending === 'scan'}
					disabled={offline || sending !== undefined}
					onclick={() => (scanning = true)}
				>
					{m.attendance_scan_qr()}
				</Button>
			{/if}
			<Button
				variant={canScan ? 'ghost' : 'tonal'}
				icon={way === 'code' ? IconLink : IconDotsNine}
				disabled={sending !== undefined}
				onclick={() => change(way === 'code' ? 'link' : 'code')}
			>
				{way === 'code' ? m.attendance_have_link() : m.attendance_have_code()}
			</Button>
		</div>
	</div>
</Overlay>

<CheckInScanner
	bind:open={scanning}
	onscan={(raw) => {
		flow.link = raw;
		void submit('scan');
	}}
	onmanual={() => change('link')}
/>

<style>
	.ways,
	form {
		display: grid;
		gap: var(--sp-4);
	}

	.others {
		display: flex;
		flex-wrap: wrap;
		gap: var(--sp-2);
	}

	.others > :global(.btn) {
		flex: 1 1 auto;
	}
</style>
