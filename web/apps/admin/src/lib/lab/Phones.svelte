<script lang="ts" module>
	export { preview };

	interface Pairing {
		code: string;
		madeAtMs: number;
		endsAtMs: number;
		/** The devices there were before, so that the one that uses it stands out. */
		known: ReadonlySet<string>;
	}

	/** Stays while another page is open, for as long as it works. */
	const codes = new WeakMap<AccountApi, Pairing>();
</script>

<script lang="ts">
	import type { Device } from '@mybicocca/lab-server/protocol';
	import { untrack } from 'svelte';
	import { flip } from 'svelte/animate';
	import { fade } from 'svelte/transition';
	import IconCheck from '~icons/material-symbols/check-circle';
	import IconPhone from '~icons/material-symbols/smartphone-outline';
	import IconTrash from '~icons/material-symbols/delete-outline';
	import IconX from '~icons/material-symbols/close';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import Fold from '#lib/ui/Fold.svelte';
	import Ghost from '#lib/ui/Ghost.svelte';
	import Nothing from '#lib/ui/Nothing.svelte';
	import Online from '#lib/ui/Online.svelte';
	import PageHead from '#lib/ui/PageHead.svelte';
	import Shape from '#lib/ui/Shape.svelte';
	import { still } from '#lib/ui/still.ts';
	import { ApiError, type AccountApi } from '#lib/api.ts';
	import CodeBoxes from './CodeBoxes.svelte';
	import Computer from './Computer.svelte';
	import { demoLab } from './demo.ts';
	import FaceButton from './FaceButton.svelte';
	import type { Lab } from './lab.ts';
	import { lookOf } from './phones/phones.ts';
	import Self from './Phones.svelte';
	import { dayOf, lastSeen } from '#lib/when.ts';

	let { lab }: { lab: Lab } = $props();

	const { account, venue, me } = $derived(lab);
	const sees = $derived(lab.may('phones', 'view'));
	const pairs = $derived(lab.may('phones', 'edit'));
	const id = $props.id();

	let devices = $state.raw<Device[]>();
	let problem = $state<string>();
	let code = $state.raw(
		untrack(() => {
			const kept = codes.get(account);
			return kept && kept.endsAtMs > Date.now() ? kept : undefined;
		})
	);
	let arrived = $state.raw<Device>();
	let asking = $state(false);
	let removing = $state.raw<Device | null>(null);
	/** Kept while the dialog fades, so that its text doesn't change under the eyes. */
	let named = $state.raw<Device | null>(null);
	let now = $state(Date.now());
	let list = $state<HTMLElement>();

	let asked = 0;

	async function load() {
		const mine = ++asked;
		try {
			const all = await account.devices();
			if (mine !== asked) return;
			devices = all;
			problem = undefined;
			greet();
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			if (mine === asked)
				problem = `${devices ? 'The list may be out of date' : "The list didn't load"}: ${e.message}`;
		}
	}

	function show(next: Pairing | undefined): void {
		code = next;
		if (next) codes.set(account, next);
		else codes.delete(account);
	}

	async function pair() {
		asking = true;
		problem = arrived = undefined;
		try {
			const [all, made] = await Promise.all([account.devices(), account.pairingCode()]);
			devices = all;
			now = Date.now();
			show({ ...made, madeAtMs: now, known: new Set(all.map((d) => d.id)) });
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			problem = `There is no code: ${e.message}`;
		} finally {
			asking = false;
		}
	}

	/** Closes the code once a device has used it. */
	function greet(): void {
		const known = code?.known;
		if (!known) return;
		const one = devices?.find((d) => !known.has(d.id) && [me.id, me.name].includes(d.pairedBy));
		if (!one) return;
		arrived = one;
		show(undefined);
	}

	$effect(() => {
		// A device came or went.
		void connected;
		void venue.link;
		if (sees) void load();
	});

	$effect(() => {
		if (!code) return;
		const ticking = setInterval(() => (now = Date.now()), 1000);
		const looking = setInterval(() => now < code!.endsAtMs && void load(), 3000);
		return () => {
			clearInterval(ticking);
			clearInterval(looking);
		};
	});

	const left = $derived(code ? Math.max(code.endsAtMs - now, 0) : 0);
	const share = $derived(code ? left / Math.max(code.endsAtMs - code.madeAtMs, 1) : 0);
	const clock = $derived.by(() => {
		const s = Math.ceil(left / 1000);
		return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
	});

	/** Whoever is connected right now; nobody can be told of without a connection. */
	const connected = $derived(
		venue.link === 'live'
			? venue.people
					.filter((p) => p.kind === 'device')
					.map((p) => p.id)
					.join()
			: ''
	);
	const here = $derived(new Set(connected.split(',')));
	const figures = $derived([
		{ value: `${devices?.filter((d) => here.has(d.id)).length ?? 0}`, text: 'connected now' },
		{ value: `${devices?.length ?? 0}`, text: 'paired' }
	]);

	/** Brings the tile of the device that just arrived into view. */
	const welcome = (device: Device) => (node: HTMLElement) => {
		if (device.id === arrived?.id)
			node.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' });
	};
</script>

<div class="page">
	<PageHead
		look="labs"
		icon={IconPhone}
		shape="clover4"
		title="Phones"
		level={2}
		figures={devices ? figures : sees && !problem ? null : []}
	>
		{#snippet about()}
			{#if !sees}
				Your tags don't let you see the phones.
			{:else if !pairs}
				These phones get every change made here and send their own. Your tags let you see them, not
				pair or remove them.
			{:else}
				A paired phone gets every change made here and sends its own. Pair a computer the same way
				to use it with labtools.
			{/if}
		{/snippet}
		{#snippet aside()}
			{#if pairs && !code}
				<Button variant="primary" icon={IconPhone} disabled={asking} onclick={pair}>
					Pair a phone
				</Button>
			{/if}
		{/snippet}
	</PageHead>

	<div class="code">
		<Fold open={!!code}>
			{#if code}
				<section class={['pairing', { late: left < 60_000 }]} aria-labelledby="{id}-code">
					<svg class="fuse" aria-hidden="true">
						<rect class="track" pathLength="1" />
						{#if left > 0}<rect pathLength="1" style:stroke-dasharray="{share.toFixed(4)} 1" />{/if}
					</svg>
					<div class="top">
						<div>
							<h3 id="{id}-code">
								{left > 0 ? 'Type this code on the phone' : 'This code is no longer valid'}
							</h3>
							<p>
								{left > 0
									? 'In Lab, open Record, then Server.'
									: 'A code works once and for ten minutes.'}
							</p>
						</div>
						{#if left > 0}
							<span class="left figures" role="timer" aria-label="{clock} left">{clock}</span>
						{/if}
						<Button variant="quiet" icon={IconX} label="Close" onclick={() => show(undefined)} />
					</div>
					{#if left > 0}
						<CodeBoxes code={code.code}>
							<p class="waiting"><span class="dot"></span>Waiting for the phone</p>
						</CodeBoxes>
					{:else}
						<div class="again">
							<Button variant="primary" icon={IconPhone} disabled={asking} onclick={pair}>
								Make a new one
							</Button>
						</div>
					{/if}
				</section>
			{/if}
		</Fold>
	</div>

	<div role="status" class={{ silent: !arrived }}>
		{#if arrived}
			<p class="done" in:fade={{ duration: 160 }}>
				<IconCheck aria-hidden="true" />{arrived.name} is paired and gets the building now.
			</p>
		{/if}
	</div>

	{#if problem}
		<p class="problem" role="alert">
			{problem}.
			{#if !devices}<Button onclick={load}>Try again</Button>{/if}
		</p>
	{/if}

	{#if devices?.length}
		<ul role="list" tabindex="-1" aria-label="Paired phones and computers" bind:this={list}>
			{#each devices as device (device.id)}
				{@const look = lookOf(device.model)}
				{@const online = here.has(device.id)}
				{@const by = venue.profiles.get(device.pairedBy)?.email ?? device.pairedBy}
				<li
					class={{ new: device.id === arrived?.id }}
					animate:flip={{ duration: still() ? 0 : 260 }}
					{@attach welcome(device)}
				>
					<div class={['stage', { lit: online }]}>
						<div class="shape"><Shape of={device.name} turns={online} /></div>
						{#if look.picture}
							<img src={look.picture} alt="" />
						{:else}
							<Computer width={94} />
						{/if}
						{#if online}<Online size={17} />{/if}
					</div>
					<div class="text">
						<h3>
							{device.name}
							{#if look.name}
								<span class="dash">-</span> <span class="model">{look.name}</span>
							{/if}
						</h3>
						<p>
							<FaceButton
								{lab}
								who={by}
								size={22}
								tip="Paired by {venue.nameOf(by)} on {dayOf(device.pairedAtMs)}"
								label="Paired by {venue.nameOf(by)} on {dayOf(device.pairedAtMs)}. Show the profile"
							/>
							{online ? 'Connected now' : `Last seen ${lastSeen(device.seenAtMs)}`}
						</p>
					</div>
					{#if pairs}
						<Button
							variant="quiet"
							icon={IconTrash}
							label="Remove {device.name}"
							onclick={() => (removing = named = device)}
						/>
					{/if}
				</li>
			{/each}
		</ul>
	{:else if devices}
		<Nothing title="No phone is paired yet" shape="cookie6">
			Until then the phones keep their own beacons and checkpoints, and their recordings stay on
			them.
		</Nothing>
	{:else if sees && !problem}
		<Ghost label="Loading the phones" height={176} />
	{/if}
</div>

<Confirm
	bind:open={() => !!removing, (open) => !open && (removing = null)}
	title="Remove {named?.name}?"
	action="Remove"
	danger
	onconfirm={async () => {
		const { id: gone } = removing!;
		await account.removeDevice(gone);
		devices = devices?.filter((d) => d.id !== gone);
		if (arrived?.id === gone) arrived = undefined;
		// The button that asked is gone, and the keyboard's place with it.
		setTimeout(() => list?.focus());
	}}
>
	<p>
		It stops syncing at once. What it changed and recorded stays here, and it keeps its own copy. To
		connect it again you need a new code.
	</p>
</Confirm>

{#snippet preview()}
	{#each [demoLab(), demoLab([], { devices: [] }), demoLab([], { readonly: true })] as one, i (i)}
		<div style="margin-inline: -24px; padding: 24px; background: var(--bg)"><Self lab={one} /></div>
	{/each}
{/snippet}

<style>
	.page {
		--ghost: var(--surface);
		--ghost-round: var(--r-lg);
		display: flex;
		flex-direction: column;
		gap: 16px;
		inline-size: min(1080px, 100%);
		margin-inline: auto;
	}

	p {
		color: var(--text-muted);
		font: var(--type-ui);
		text-wrap: pretty;
	}

	h3 {
		font: var(--type-title-s);
	}

	.problem {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 12px;
		color: var(--danger);
	}

	/* Its gap opens and closes with it. */
	.code {
		margin-block-end: -16px;
	}

	.pairing {
		--fuse: var(--halo-dot);
		position: relative;
		display: grid;
		gap: 14px;
		margin-block-end: 16px;
		padding: 20px 22px 18px;
		border-radius: var(--r-lg);
		background: var(--surface);
	}

	.late {
		--fuse: var(--warning-graphic);
	}

	/* The time that is left, as the card's own outline burning down. */
	.fuse {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		pointer-events: none;
	}

	.fuse rect {
		x: 1.5px;
		y: 1.5px;
		width: calc(100% - 3px);
		height: calc(100% - 3px);
		rx: 22.5px;
		fill: none;
		stroke: var(--fuse);
		stroke-width: 3px;
		stroke-linecap: round;
		transition: stroke-dasharray 1s linear;
	}

	.fuse .track {
		stroke: var(--border);
		stroke-width: 1px;
	}

	.top {
		display: flex;
		align-items: start;
		gap: 12px;
	}

	.top > div {
		flex: 1;
	}

	.pairing h3 {
		font: var(--type-title-m);
	}

	/* Beside each other, or the boxes would be far wider than high. */
	@media (min-width: 960px) {
		.pairing {
			grid-template-columns: max-content minmax(0, 1fr) auto auto;
			align-items: start;
			column-gap: 28px;
			padding-inline: 24px 16px;
		}

		.top {
			display: contents;
		}

		/* All in the middle of the boxes, which are 48 pixels high. */
		.top > .left {
			line-height: 48px;
		}

		.top > :global(.button) {
			grid-area: 1 / 4;
			margin: 6px 0 0 -16px;
		}

		.pairing > :global(.code),
		.again {
			grid-area: 1 / 2;
		}

		.again {
			justify-self: end;
			margin-block: 6px;
		}
	}

	.left {
		font: var(--type-title-m);
		font-size: 1.625rem;
	}

	.late .left {
		color: var(--warning);
	}

	.dot {
		flex: none;
		inline-size: 8px;
		block-size: 8px;
		border-radius: 50%;
		background: var(--success-solid);
	}

	.waiting {
		display: flex;
		align-items: center;
		gap: 9px;
		color: var(--text);
		font: var(--type-label);
	}

	.waiting .dot {
		background: var(--accent);
		animation: wait 1.1s ease-in-out infinite alternate;
	}

	.done {
		display: flex;
		align-items: center;
		gap: 9px;
		color: var(--text);
		font: var(--type-ui-strong);
	}

	.done :global(svg) {
		flex: none;
		inline-size: 22px;
		block-size: 22px;
		color: var(--success);
	}

	/* Always there, or a screen reader misses what appears in it. */
	.silent {
		margin-block-start: -16px;
	}

	ul {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 420px), 1fr));
		gap: 14px;
	}

	ul:focus {
		outline: none;
	}

	li {
		position: relative;
		display: flex;
		align-items: start;
		gap: 16px;
		padding: 10px;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1);
	}

	.stage {
		position: relative;
		display: grid;
		flex: none;
		place-items: center;
		inline-size: 148px;
		block-size: 156px;
		border-radius: var(--r-md);
		background: var(--surface-sunken);
	}

	.stage > :global(*) {
		grid-area: 1 / 1;
	}

	.shape {
		--shape: var(--halo-off);
		inline-size: 138px;
		block-size: 138px;
	}

	.lit > .shape {
		--shape: var(--halo);
	}

	.stage img {
		max-inline-size: 100px;
		max-block-size: 110px;
	}

	.stage > :global(:is(img, svg)) {
		z-index: 1;
	}

	@media (max-width: 520px) {
		li {
			gap: 12px;
		}

		.dash {
			display: none;
		}

		.model {
			display: block;
		}

		.stage {
			inline-size: 108px;
			block-size: 116px;
		}

		.shape {
			inline-size: 100px;
			block-size: 100px;
		}

		.stage > :global(:is(img, svg)) {
			max-inline-size: 72px;
			max-block-size: 80px;
		}
	}

	.text p {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.text {
		flex: 1;
		display: grid;
		gap: 6px;
		min-inline-size: 0;
		padding-block-start: 10px;
		overflow-wrap: break-word;
	}

	.dash,
	.model {
		color: var(--text-muted);
		font-weight: 400;
	}

	.new::after {
		position: absolute;
		inset: 0;
		border-radius: inherit;
		box-shadow: 0 0 0 3px var(--accent);
		content: '';
		opacity: 0;
		pointer-events: none;
		animation: glow 3.2s ease-out;
	}

	@keyframes wait {
		to {
			opacity: 0.45;
		}
	}

	@keyframes glow {
		10%,
		60% {
			opacity: 1;
		}
	}

	@media (prefers-reduced-motion: no-preference) {
		.new {
			animation: arrive 460ms var(--ease-out-expo);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.fuse rect {
			transition: none;
		}

		.waiting .dot {
			animation: none;
		}
	}

	@keyframes arrive {
		from {
			opacity: 0;
			scale: 0.86;
		}
	}
</style>
