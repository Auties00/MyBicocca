<!--
	Paying at a dispenser from its QR code. An online machine's sticker opens a session the machine
	then charges against, polled until it ends; an offline machine's QR is authorised over Bluetooth,
	after the student confirms the amount (Web Bluetooth needs that click).
-->
<script lang="ts">
	import { onMount, tick } from 'svelte';
	import IconBluetooth from '~icons/ph/bluetooth';
	import IconCheckCircle from '~icons/ph/check-circle-duotone';
	import IconDrop from '~icons/ph/drop-duotone';
	import IconQrCode from '~icons/ph/qr-code';
	import IconScan from '~icons/ph/scan';
	import IconWarning from '~icons/ph/warning-circle-duotone';
	import IconXCircle from '~icons/ph/x-circle-duotone';
	import { atMost } from '#lib/data/accountWrites.ts';
	import type { SessionScope } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import QrScanner from '#lib/qr/QrScanner.svelte';
	import { canScanQr } from '#lib/qr/camera.ts';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import { ownPress } from '#lib/ui/ownPress.ts';
	import Spinner from '#lib/ui/Spinner.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import type { OfflinePhase } from '../bluetooth.ts';
	import { isFailedStatus, isTerminalStatus, type TransactionStatus } from '../dispenser.ts';
	import { dispenserSession } from '../dispenserSession.svelte.ts';
	import { dispenserErrorText } from '../errors.ts';
	import { formatMilliEuros } from '../model.ts';

	interface Props {
		scope: SessionScope;
		/** The CoffeecApp account's id. */
		uid: string;
		locale: string;
		/** Below a cent the machine refuses to open: send the student to top up instead. */
		lowBalance: boolean;
		ontopup: () => void;
	}

	let { scope, uid, locale, lowBalance, ontopup }: Props = $props();

	// The page re-creates this dialog per account, so the session's account never changes.
	// svelte-ignore state_referenced_locally
	const session = dispenserSession(scope);
	const view = $derived(session.view);
	const formId = $props.id();

	let open = $state(false);
	let code = $state('');
	let codeError = $state<string>();
	let scanning = $state(false);
	let canScan = $state(false);
	let input = $state<HTMLInputElement>();

	// Leaving the page mid-session ends it too: the dialog's own close never runs.
	$effect(() => () => session.end());

	// A machine open while the page was loaded anew still is: the dialog is back with it.
	onMount(() => {
		void session.reopen(uid).then((reopened) => {
			if (reopened) open = true;
		});
	});

	/** How long the camera waits for storage to say what was never answered. */
	const RECALL_MS = 1_000;

	/** Opens on a payment still under way, else on the camera when the browser has one, else on the code field. */
	export async function show() {
		// It is just coming back by itself, or has, with the machine still open: that is not to be closed.
		if (session.view.kind === 'online') {
			open = true;
			return;
		}
		if (session.resume()) {
			open = true;
			return;
		}
		session.end();
		code = '';
		codeError = undefined;
		open = true;
		// Closed meanwhile, it has nobody to tell: the next time does.
		const recalled = session.recall(uid, () => open);
		canScan = await canScanQr();
		await atMost(recalled, RECALL_MS);
		// Dismissed, a code typed or a payment to tell of meanwhile: nothing opens over it.
		if (canScan && open && session.view.kind === 'entry') scanning = true;
		// Told late, it still comes before the next payment.
		if (await recalled) scanning = false;
	}

	function submitCode(event: SubmitEvent) {
		event.preventDefault();
		if (!code.trim()) {
			codeError = m.coffeecapp_dispenser_code_required();
			input?.focus();
			return;
		}
		void session.submit(code, lowBalance, uid);
	}

	async function again() {
		session.goOn();
		await tick();
		if (canScan) scanning = true;
		else input?.focus();
	}

	function statusText(status: TransactionStatus): string {
		switch (status) {
			case 'open':
				return m.coffeecapp_dispenser_connected();
			case 'completed':
				return m.coffeecapp_dispenser_status_completed();
			case 'cancelled':
				return m.coffeecapp_dispenser_status_cancelled();
			case 'rejected':
				return m.coffeecapp_dispenser_status_rejected();
			case 'failed':
				return m.coffeecapp_dispenser_status_failed();
			case 'error':
				return m.coffeecapp_dispenser_status_error();
			case 'unknown':
				return m.coffeecapp_dispenser_status_unknown();
		}
	}

	const OFFLINE_STEPS = [
		'searching',
		'connecting',
		'recording',
		'authorizing'
	] as const satisfies readonly OfflinePhase[];

	function phaseText(phase: OfflinePhase): string {
		switch (phase) {
			case 'searching':
				return m.coffeecapp_dispenser_offline_searching();
			case 'connecting':
				return m.coffeecapp_dispenser_offline_connecting();
			case 'recording':
				return m.coffeecapp_dispenser_offline_recording();
			case 'authorizing':
				return m.coffeecapp_dispenser_offline_authorizing();
			case 'done':
				return m.coffeecapp_dispenser_offline_done();
		}
	}
</script>

<Dialog
	bind:open
	title={m.coffeecapp_dispenser_title()}
	description={view.kind === 'entry' ? m.coffeecapp_dispenser_body() : undefined}
	size="sm"
	dismissible={!session.busy}
	onclosed={() => {
		session.goOn();
		scanning = false;
	}}
>
	{#if view.kind === 'entry'}
		<form id={formId} class="form" novalidate onsubmit={submitCode}>
			<TextField
				label={m.coffeecapp_dispenser_code()}
				bind:value={code}
				bind:input
				icon={IconQrCode}
				error={codeError}
				autocomplete="off"
				autocapitalize="characters"
				spellcheck={false}
				oninput={() => (codeError = undefined)}
			/>
			{#if canScan}
				<Button variant="ghost" icon={IconScan} onclick={() => (scanning = true)}>
					{m.coffeecapp_dispenser_scan()}
				</Button>
			{/if}
		</form>
	{:else if view.kind === 'opening'}
		<div class="state" role="status">
			<Spinner size={32} />
			<p>{m.coffeecapp_dispenser_opening()}</p>
		</div>
	{:else if view.kind === 'online'}
		{@const ended = isTerminalStatus(view.status)}
		<div class="state" role="status" aria-live="polite">
			{#if isFailedStatus(view.status)}
				<span class="glyph failed" aria-hidden="true"><IconXCircle /></span>
			{:else if ended}
				<span class="glyph" aria-hidden="true"><IconCheckCircle /></span>
			{:else}
				<span class="glyph live" aria-hidden="true"><IconDrop /></span>
			{/if}
			<p class="lead">{statusText(view.status)}</p>
			{#if !ended}<p>{m.coffeecapp_dispenser_connected_body()}</p>{/if}
		</div>
	{:else if view.kind === 'offline'}
		{@const qr = view.qr}
		{@const phase = view.phase}
		<div class="offline">
			<dl class="machine">
				<div>
					<dt>{m.coffeecapp_dispenser_machine()}</dt>
					<dd>{qr.machineName}</dd>
				</div>
				<div>
					<dt>{m.coffeecapp_amount()}</dt>
					<dd class="amount">{formatMilliEuros(qr.amountMilliEuros, locale)}</dd>
				</div>
			</dl>
			{#if phase === null}
				<p>{m.coffeecapp_dispenser_offline_body()}</p>
			{:else if phase === 'done'}
				<div class="state" role="status">
					<span class="glyph" aria-hidden="true"><IconCheckCircle /></span>
					<p class="lead">{phaseText('done')}</p>
				</div>
			{:else}
				{@const at = OFFLINE_STEPS.indexOf(phase)}
				<ol class="steps" aria-live="polite">
					{#each OFFLINE_STEPS as step, index (step)}
						<li class={{ done: index < at, current: index === at }}>
							{#if index === at}<Spinner size={16} />{:else}<span class="dot"></span>{/if}
							<span>{phaseText(step)}</span>
						</li>
					{/each}
				</ol>
			{/if}
		</div>
	{:else}
		{@const text = dispenserErrorText(view.error)}
		<div role="alert">
			<EmptyState
				size="section"
				icon={IconWarning}
				tone="warning"
				title={text.title}
				body={view.detail ?? text.body}
			/>
		</div>
	{/if}

	{#snippet footer()}
		{#if view.kind === 'entry'}
			<Button variant="ghost" onclick={() => (open = false)}>{m.coffeecapp_cancel()}</Button>
			<Button type="submit" form={formId} variant="solid">{m.coffeecapp_dispenser_connect()}</Button
			>
		{:else if view.kind === 'online'}
			{#if isTerminalStatus(view.status)}
				<Button variant="ghost" onclick={again}>{m.coffeecapp_dispenser_another()}</Button>
				<Button variant="solid" onclick={() => (open = false)}>{m.coffeecapp_done()}</Button>
			{:else}
				<!-- It ends the session, and can come under a finger in the dialog already open. -->
				<Button variant="tonal" onclick={() => (open = false)} {@attach ownPress}
					>{m.coffeecapp_dispenser_close()}</Button
				>
			{/if}
		{:else if view.kind === 'offline'}
			{@const qr = view.qr}
			{#if view.phase === null}
				<Button variant="ghost" onclick={() => (open = false)}>{m.coffeecapp_cancel()}</Button>
				<Button
					variant="solid"
					icon={IconBluetooth}
					onclick={() => void session.authorizeOffline(uid)}
					>{m.coffeecapp_dispenser_offline_pay({
						amount: formatMilliEuros(qr.amountMilliEuros, locale)
					})}</Button
				>
			{:else if view.phase === 'done'}
				<Button variant="solid" onclick={() => (open = false)}>{m.coffeecapp_done()}</Button>
			{/if}
		{:else if view.kind === 'error'}
			{#if view.error === 'low_balance'}
				<Button variant="ghost" onclick={() => (open = false)}>{m.coffeecapp_cancel()}</Button>
				<Button
					variant="solid"
					onclick={() => {
						open = false;
						ontopup();
					}}>{m.coffeecapp_top_up()}</Button
				>
			{:else if view.error === 'unclear' || view.error === 'unconfirmed' || view.error === 'lost'}
				<!-- The balance is looked at first: trying again isn't the way on. -->
				<Button variant="ghost" onclick={again}>{m.coffeecapp_try_again()}</Button>
				<Button variant="solid" onclick={() => (open = false)}>{m.ui_close()}</Button>
			{:else}
				<Button variant="ghost" onclick={() => (open = false)}>{m.coffeecapp_cancel()}</Button>
				<Button variant="solid" onclick={again}>{m.coffeecapp_try_again()}</Button>
			{/if}
		{/if}
	{/snippet}
</Dialog>

{#if scanning}
	<QrScanner
		title={m.coffeecapp_dispenser_scanner_title()}
		hint={m.coffeecapp_dispenser_scanner_hint()}
		manualLabel={m.coffeecapp_dispenser_type_code()}
		onscan={(raw) => {
			scanning = false;
			void session.submit(raw, lowBalance, uid);
		}}
		onclose={() => (scanning = false)}
		onmanual={async () => {
			scanning = false;
			await tick();
			input?.focus();
		}}
	/>
{/if}

<style>
	.form {
		display: grid;
		justify-items: start;
		gap: var(--sp-3);
	}

	.form > :global(:first-child) {
		justify-self: stretch;
	}

	.state {
		display: grid;
		justify-items: center;
		gap: var(--sp-2);
		padding-block: var(--sp-4);
		text-align: center;
	}

	.state p,
	.offline p {
		margin: 0;
		color: var(--text-muted);
	}

	.state .lead {
		color: var(--text);
		font: var(--type-title-s);
	}

	.glyph {
		display: inline-grid;
		place-items: center;
		inline-size: 64px;
		block-size: 64px;
		border-radius: 50%;
		background: var(--container);
		color: var(--on-container);
		font-size: 2rem;
	}

	.glyph.failed {
		background: var(--danger-container);
		color: var(--on-danger-container);
	}

	.glyph.live {
		animation: pulse 1.8s var(--ease-out) infinite;
	}

	@keyframes pulse {
		0% {
			box-shadow: 0 0 0 0 color-mix(in oklch, var(--accent) 35%, transparent);
		}
		100% {
			box-shadow: 0 0 0 18px transparent;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.glyph.live {
			animation: none;
		}
	}

	.offline {
		display: grid;
		gap: var(--sp-4);
	}

	.machine {
		display: grid;
		grid-template-columns: 1fr auto;
		gap: var(--sp-3);
		margin: 0;
		padding: var(--sp-4);
		border-radius: var(--r-md);
		background: var(--surface-sunken);
	}

	.machine dt {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.machine dd {
		margin: 0;
		font-weight: 600;
		overflow-wrap: anywhere;
	}

	.machine .amount {
		font: var(--type-title-s);
		font-variant-numeric: tabular-nums;
		text-align: end;
	}

	.steps {
		display: grid;
		gap: var(--sp-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.steps li {
		display: flex;
		align-items: center;
		gap: var(--sp-2);
		color: var(--text-muted);
	}

	.steps li.current {
		color: var(--text);
		font-weight: 600;
	}

	.steps li.done {
		color: var(--success);
	}

	.dot {
		inline-size: 16px;
		block-size: 16px;
		border-radius: 50%;
		box-shadow: inset 0 0 0 2px currentColor;
	}

	.steps li.done .dot {
		background: currentColor;
	}
</style>
