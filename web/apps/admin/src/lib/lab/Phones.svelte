<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Device } from '@mybicocca/lab-server/protocol';
	import IconPhone from '~icons/ph/device-mobile';
	import Button from '#lib/ui/Button.svelte';
	import { ApiError, devices as listDevices, pairingCode, removeDevice } from './api.ts';
	import { demoLab } from './demo.ts';
	import type { Lab } from './lab.ts';
	import Self from './Phones.svelte';
	import { when } from './when.ts';

	interface Props {
		lab: Lab;
		/** For previews; asked from the server otherwise. */
		paired?: Device[];
	}

	let { lab, paired }: Props = $props();

	const { readonly } = $derived(lab);

	let devices = $state.raw<Device[]>();
	let problem = $state<string>();
	let code = $state.raw<{ code: string; endsAtMs: number }>();
	let removing = $state<string | null>(null);
	let now = $state(Date.now());

	async function attempt(what: () => Promise<void>) {
		problem = undefined;
		try {
			await what();
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			problem = e.message;
		}
	}

	const load = () =>
		attempt(async () => {
			devices = paired ?? (await listDevices());
		});

	const pair = () =>
		attempt(async () => {
			code = await pairingCode();
			now = Date.now();
		});

	const remove = (id: string) =>
		attempt(async () => {
			removing = null;
			await removeDevice(id);
			await load();
		});

	$effect(() => {
		if (!readonly) void load();
	});

	/** While a code is shown, watches for the phone that uses it. */
	$effect(() => {
		if (!code) return;
		const known = devices?.length ?? 0;
		const timer = setInterval(async () => {
			now = Date.now();
			if (now > code!.endsAtMs) code = undefined;
			else if (Math.floor(now / 1000) % 3 === 0) {
				await load();
				if ((devices?.length ?? 0) > known) code = undefined;
			}
		}, 1000);
		return () => clearInterval(timer);
	});

	const left = $derived.by(() => {
		const s = Math.max(Math.round(((code?.endsAtMs ?? 0) - now) / 1000), 0);
		return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
	});
</script>

<div class="page">
	<h2>Phones</h2>
	{#if readonly}
		<p>Only editors can pair phones.</p>
	{:else}
		<p>
			A paired phone sees every change made here and sends its own. Pair a computer the same way to
			use it with labtools.
		</p>

		{#if code}
			<div class="code">
				<p>In Lab on the phone, open Record, then Server, and type this code:</p>
				<output>{code.code.slice(0, 4)} {code.code.slice(4)}</output>
				<p>Works once, for another {left}</p>
				<Button variant="quiet" onclick={() => (code = undefined)}>Close</Button>
			</div>
		{:else}
			<div><Button variant="primary" icon={IconPhone} onclick={pair}>Pair a phone</Button></div>
		{/if}

		{#if problem}<p class="problem" role="alert">{problem}</p>{/if}

		{#if devices?.length}
			<ul role="list">
				{#each devices as device (device.id)}
					<li>
						<div>
							<p class="name">{device.name}</p>
							<p>Last seen {when(device.seenAtMs)}, paired by {device.pairedBy}</p>
						</div>
						{#if removing === device.id}
							<Button variant="danger" onclick={() => remove(device.id)}>Cut it off</Button>
							<Button variant="quiet" onclick={() => (removing = null)}>Keep it</Button>
						{:else}
							<Button variant="quiet" onclick={() => (removing = device.id)}>Remove</Button>
						{/if}
					</li>
				{/each}
			</ul>
		{:else if devices}
			<p>No phone is paired yet.</p>
		{/if}
	{/if}
</div>

{#snippet preview()}
	{@const day = 86_400_000}
	<Self
		lab={demoLab()}
		paired={[
			{
				id: 'a',
				name: 'Phone A',
				model: 'SM-S928B',
				pairedBy: 'editor@example.org',
				pairedAtMs: Date.now() - 9 * day,
				seenAtMs: Date.now() - 60_000
			},
			{
				id: 'b',
				name: 'Desk PC',
				model: 'computer',
				pairedBy: 'ada@example.org',
				pairedAtMs: Date.now() - 4 * day,
				seenAtMs: Date.now() - 2 * day
			}
		]}
	/>
{/snippet}

<style>
	.page {
		display: grid;
		gap: 16px;
		max-inline-size: 640px;
		margin-inline: auto;
	}

	p {
		color: var(--text-muted);
		font: var(--type-ui);
		text-wrap: pretty;
	}

	.problem {
		color: var(--danger);
	}

	.code {
		display: grid;
		justify-items: center;
		gap: 8px;
		padding: 20px;
		border-radius: var(--r-md);
		background: var(--surface);
		box-shadow: inset 0 0 0 1px var(--hairline-strong);
	}

	output {
		font: 600 2rem / 1.3 var(--font-ui);
		font-variant-numeric: tabular-nums;
		letter-spacing: 0.06em;
	}

	li {
		display: flex;
		align-items: center;
		gap: 4px;
		padding-block: 10px;
		border-block-end: 1px solid var(--hairline);
	}

	li div {
		flex: 1;
		min-inline-size: 0;
	}

	.name {
		color: var(--text);
		font: var(--type-ui-strong);
	}
</style>
