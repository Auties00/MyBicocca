<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Device } from '@mybicocca/lab-server/protocol';
	import { flip } from 'svelte/animate';
	import { fade } from 'svelte/transition';
	import IconCheck from '~icons/ph/check-circle-fill';
	import IconPhone from '~icons/ph/device-mobile-bold';
	import IconTrash from '~icons/ph/trash-fill';
	import IconX from '~icons/ph/x-bold';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import Fold from '#lib/ui/Fold.svelte';
	import Online from '#lib/ui/Online.svelte';
	import Shape from '#lib/ui/Shape.svelte';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';
	import { still } from '#lib/ui/still.ts';
	import { ApiError } from './api.ts';
	import CodeBoxes from './CodeBoxes.svelte';
	import Computer from './Computer.svelte';
	import { demoLab } from './demo.ts';
	import type { Lab } from './lab.ts';
	import { lookOf } from './phones/phones.ts';
	import Self from './Phones.svelte';
	import { dayOf, lastSeen } from './when.ts';

	let { lab }: { lab: Lab } = $props();

	const { readonly, account, venue, me } = $derived(lab);
	const id = $props.id();

	let devices = $state.raw<Device[]>();
	let problem = $state<string>();
	let code = $state.raw<{ code: string; endsAtMs: number; madeAtMs: number }>();
	/** The devices there were before the code, so that the one that uses it stands out. */
	let known = new Set<string>();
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

	async function pair() {
		asking = true;
		problem = arrived = undefined;
		try {
			const [all, made] = await Promise.all([account.devices(), account.pairingCode()]);
			devices = all;
			known = new Set(all.map((d) => d.id));
			now = Date.now();
			code = { ...made, madeAtMs: now };
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			problem = `There is no code: ${e.message}`;
		} finally {
			asking = false;
		}
	}

	/** Closes the code once a device has used it. */
	function greet(): void {
		if (!code) return;
		const one = devices?.find((d) => !known.has(d.id) && [me.id, me.name].includes(d.pairedBy));
		if (!one) return;
		arrived = one;
		code = undefined;
	}

	$effect(() => {
		// A device came or went.
		void connected;
		void venue.link;
		if (!readonly) void load();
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

	const pictureOf = (email: string) => {
		const sha = venue.profiles.get(email)?.picture;
		return sha ? lab.api.pictureUrl(sha) : undefined;
	};

	/** Brings the tile of the device that just arrived into view. */
	const welcome = (device: Device) => (node: HTMLElement) => {
		if (device.id === arrived?.id)
			node.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' });
	};
</script>

<div class="page">
	<header>
		<div>
			<h2>Phones</h2>
			<p>
				{#if readonly}
					Only editors can see and pair phones.
				{:else}
					A paired phone gets every change made here and sends its own. Pair a computer the same way
					to use it with labtools.
				{/if}
			</p>
		</div>
		{#if !readonly && !code}
			<Button variant="primary" icon={IconPhone} disabled={asking} onclick={pair}>
				Pair a phone
			</Button>
		{/if}
	</header>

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
						<Button variant="quiet" icon={IconX} label="Close" onclick={() => (code = undefined)} />
					</div>
					{#if left > 0}
						<CodeBoxes code={code.code}>
							<p class="waiting"><span class="dot"></span>Waiting for the phone</p>
						</CodeBoxes>
					{:else}
						<div>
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
						<div class="shape"><Shape of={device.name} /></div>
						{#if look.picture}
							<img src={look.picture} alt="" />
						{:else}
							<Computer width={76} />
						{/if}
						{#if online}<Online size={15} />{/if}
					</div>
					<div class="text">
						<h3>
							{device.name}{#if look.name}<span class="model">{` - ${look.name}`}</span>{/if}
						</h3>
						<p>
							<button
								class="by"
								aria-label="Paired by {venue.nameOf(by)} on {dayOf(device.pairedAtMs)}"
								{@attach tooltip(() => ({
									text: `Paired by ${venue.nameOf(by)} on ${dayOf(device.pairedAtMs)}`,
									tap: true
								}))}
							>
								<Avatar id={by} name={venue.nameOf(by)} picture={pictureOf(by)} size={22} />
							</button>
							{online ? 'Connected now' : `Last seen ${lastSeen(device.seenAtMs)}`}
						</p>
					</div>
					<Button
						variant="quiet"
						icon={IconTrash}
						label="Remove {device.name}"
						onclick={() => (removing = named = device)}
					/>
				</li>
			{/each}
		</ul>
	{:else if devices}
		<div class="nothing">
			<h3>No phone is paired yet</h3>
			<p>
				Until then the phones keep their own beacons and checkpoints, and their recordings stay on
				them.
			</p>
		</div>
	{:else if !readonly && !problem}
		<ul role="list" aria-busy="true" aria-label="Loading the phones">
			{#each [1, 2, 3] as i (i)}<li class="ghost"></li>{/each}
		</ul>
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
		display: flex;
		flex-direction: column;
		gap: 20px;
		inline-size: min(1080px, 100%);
		margin-inline: auto;
	}

	header {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		justify-content: space-between;
		gap: 12px 24px;
	}

	h2 {
		font: var(--type-title-l);
	}

	p {
		color: var(--text-muted);
		font: var(--type-ui);
		text-wrap: pretty;
	}

	header p {
		max-inline-size: 62ch;
		margin-block-start: 4px;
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
		margin-block-end: -20px;
	}

	.pairing {
		--fuse: var(--halo-dot);
		position: relative;
		display: grid;
		gap: 14px;
		inline-size: min(640px, 100%);
		margin-block-end: 20px;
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
		margin-block-start: -20px;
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
		inline-size: 116px;
		block-size: 124px;
		border-radius: var(--r-md);
		background: var(--surface-sunken);
	}

	.stage > :global(*) {
		grid-area: 1 / 1;
	}

	.shape {
		--shape: var(--halo-off);
		inline-size: 108px;
		block-size: 108px;
	}

	.lit > .shape {
		--shape: var(--halo);
	}

	.stage img {
		max-inline-size: 78px;
		max-block-size: 84px;
	}

	.stage > :global(:is(img, svg)) {
		z-index: 1;
	}

	.text p {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.by {
		display: grid;
		flex: none;
		border-radius: 50%;
		cursor: default;
	}

	.text {
		flex: 1;
		display: grid;
		gap: 6px;
		min-inline-size: 0;
		padding-block-start: 10px;
		overflow-wrap: anywhere;
	}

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

	.ghost {
		block-size: 144px;
		animation: wait 1.2s ease-in-out infinite alternate;
	}

	.nothing {
		display: grid;
		gap: 4px;
		max-inline-size: 60ch;
		padding: 22px 24px;
		border-radius: var(--r-lg);
		background: var(--surface);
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

		.waiting .dot,
		.ghost {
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
