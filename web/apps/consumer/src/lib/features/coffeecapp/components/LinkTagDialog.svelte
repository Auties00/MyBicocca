<!--
	Links a key fob: read with NFC where the browser can (Chrome on Android only), from the QR code
	printed on it with any camera, or typed from the code beside it. A fob already linked is replaced.
-->
<script lang="ts">
	import { tick } from 'svelte';
	import IconNfc from '~icons/ph/contactless-payment';
	import IconScan from '~icons/ph/scan';
	import IconWifi from '~icons/ph/wifi-high';
	import type { SessionScope } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import QrScanner from '#lib/qr/QrScanner.svelte';
	import { canScanQr } from '#lib/qr/camera.ts';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { linkTag } from '../api.ts';
	import { invalidateAccount } from '../session.ts';
	import { describeTagError } from '../errors.ts';
	import { formatTagUid, normalizeTagUid } from '../model.ts';
	import { NfcError, isNfcSupported, readTagUid } from '../nfc.ts';

	interface Props {
		scope: SessionScope;
		/** The fob linked now, which a new one replaces. */
		currentUid: string | null;
	}

	let { scope, currentUid }: Props = $props();

	const formId = $props.id();
	let open = $state(false);
	let value = $state('');
	let error = $state<string>();
	let busy = $state(false);
	let reading = $state(false);
	let nfcFailure = $state('');
	let input = $state<HTMLInputElement>();
	let abort: AbortController | null = null;

	const nfc = isNfcSupported();
	const uid = $derived(normalizeTagUid(value));

	// The NFC reader lets go with the page too, not only when the dialog closes.
	$effect(() => () => stopReading());

	let canScan = $state(false);
	let scanning = $state(false);

	export function show() {
		value = '';
		error = undefined;
		nfcFailure = '';
		open = true;
		void canScanQr().then((supported) => (canScan = supported));
	}

	/** The fob's QR holds its tag URL, which reads as its UID. */
	async function scanned(raw: string) {
		scanning = false;
		const read = normalizeTagUid(raw);
		value = read ? formatTagUid(read) : raw.trim();
		error = read ? undefined : m.coffeecapp_tag_qr_invalid();
		await tick();
		input?.focus();
	}

	async function read() {
		stopReading();
		const controller = new AbortController();
		abort = controller;
		reading = true;
		nfcFailure = '';
		try {
			value = formatTagUid(await readTagUid(controller.signal));
			error = undefined;
		} catch (failure) {
			if (controller.signal.aborted) return;
			nfcFailure =
				failure instanceof NfcError && failure.failure === 'denied'
					? m.coffeecapp_tag_nfc_denied()
					: m.coffeecapp_tag_nfc_failed();
		} finally {
			// The reader stops with its read (see readTagUid); this only clears the state.
			if (abort === controller) {
				abort = null;
				reading = false;
			}
		}
	}

	function stopReading() {
		abort?.abort();
		abort = null;
		reading = false;
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		if (!uid) {
			error = m.coffeecapp_tag_uid_invalid();
			input?.focus();
			return;
		}
		if (uid === currentUid) {
			error = m.coffeecapp_tag_already_yours();
			return;
		}
		stopReading();
		busy = true;
		error = undefined;
		try {
			await linkTag(scope, uid, currentUid);
			open = false;
			toast.success(m.coffeecapp_tag_linked_done());
			invalidateAccount(scope);
		} catch (failure) {
			error = describeTagError(failure);
			await tick();
			input?.select();
		} finally {
			busy = false;
		}
	}
</script>

<Dialog
	bind:open
	title={currentUid ? m.coffeecapp_tag_change() : m.coffeecapp_link_tag()}
	description={nfc ? m.coffeecapp_link_tag_body_nfc() : m.coffeecapp_link_tag_body()}
	size="sm"
	dismissible={!busy}
	onclosed={stopReading}
>
	<form id={formId} class="form" novalidate onsubmit={submit}>
		{#if currentUid}
			<Banner
				tone="info"
				message={m.coffeecapp_tag_replace_note({ uid: formatTagUid(currentUid) })}
			/>
		{/if}
		{#if nfc}
			<div class={['reader', { reading }]} role="status" aria-live="polite">
				<span class="waves" aria-hidden="true"><IconWifi /></span>
				<div>
					<p class="title">
						{reading ? m.coffeecapp_tag_nfc_reading() : m.coffeecapp_tag_nfc_title()}
					</p>
					<p>
						{nfcFailure ||
							(reading ? m.coffeecapp_tag_nfc_reading_body() : m.coffeecapp_tag_nfc_body())}
					</p>
				</div>
				<Button
					variant={reading ? 'ghost' : 'tonal'}
					size="sm"
					disabled={busy}
					onclick={() => (reading ? stopReading() : void read())}
					>{reading ? m.coffeecapp_cancel() : m.coffeecapp_tag_nfc_read()}</Button
				>
			</div>
		{/if}
		<TextField
			label={m.coffeecapp_tag_uid()}
			description={m.coffeecapp_tag_uid_hint()}
			icon={IconNfc}
			placeholder="04 A1 B2 C3 D4 E5 F6"
			autocapitalize="characters"
			autocomplete="off"
			spellcheck={false}
			bind:value
			bind:input
			{error}
			disabled={busy}
			oninput={() => (error = undefined)}
			data-autofocus={nfc ? undefined : true}
		/>
		{#if canScan}
			<Button variant="ghost" icon={IconScan} disabled={busy} onclick={() => (scanning = true)}>
				{m.coffeecapp_tag_scan_qr()}
			</Button>
		{/if}
	</form>
	{#snippet footer()}
		<Button variant="ghost" onclick={() => (open = false)} disabled={busy}
			>{m.coffeecapp_cancel()}</Button
		>
		<Button variant="solid" type="submit" form={formId} loading={busy}
			>{busy ? m.coffeecapp_linking() : m.coffeecapp_link_tag()}</Button
		>
	{/snippet}
</Dialog>

{#if scanning}
	<QrScanner
		title={m.coffeecapp_tag_scanner_title()}
		hint={m.coffeecapp_tag_scanner_hint()}
		manualLabel={m.coffeecapp_tag_type_code()}
		onscan={scanned}
		onclose={() => (scanning = false)}
	/>
{/if}

<style>
	.form {
		display: grid;
		justify-items: start;
		gap: var(--sp-4);
	}

	.form > :global(:not(button)) {
		justify-self: stretch;
	}

	.reader {
		display: flex;
		align-items: center;
		gap: var(--sp-3);
		padding: var(--sp-3) var(--sp-4);
		border-radius: var(--r-md);
		background: var(--surface-sunken);
	}

	.reader > div {
		flex: 1;
		min-inline-size: 0;
	}

	.reader p {
		margin: 0;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.reader .title {
		color: var(--text);
		font: var(--type-label);
		font-weight: 600;
	}

	.waves {
		display: inline-grid;
		flex: none;
		place-items: center;
		inline-size: 40px;
		block-size: 40px;
		border-radius: 50%;
		background: var(--container);
		color: var(--on-container);
		font-size: 1.25rem;
		transform: rotate(90deg);
	}

	.reading .waves {
		animation: ping 1.4s var(--ease-out) infinite;
	}

	@keyframes ping {
		0% {
			box-shadow: 0 0 0 0 color-mix(in oklch, var(--accent) 40%, transparent);
		}
		100% {
			box-shadow: 0 0 0 14px transparent;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.reading .waves {
			animation: none;
		}
	}
</style>
