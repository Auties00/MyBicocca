<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import {
		diagnosticId,
		PLATFORMS,
		type Platform,
		type Step,
		type Trail
	} from '@mybicocca/lab-server/protocol';
	import IconProblem from '~icons/material-symbols/warning';
	import IconCode from '~icons/material-symbols/badge-outline';
	import IconOut from '~icons/material-symbols/open-in-new';
	import { ApiError, type AppApi } from '#lib/api.ts';
	import { DEMO_CODE, demoApi } from '#lib/app/demo.ts';
	import { count, CRASH_NAMES, PLATFORM_NAMES } from '#lib/app/words.ts';
	import Button from '#lib/ui/Button.svelte';
	import Input from '#lib/ui/Input.svelte';
	import { clockTime, dayOf, fullDate, when } from '#lib/when.ts';
	import Self from './Support.svelte';
	import { NOT_A_CODE } from './asked.ts';
	import { atDepth, batches, describe, isProblem, type Depth } from './trail.ts';

	/** `first` is looked up at once. */
	let { api, first = '' }: { api: Pick<AppApi, 'trail'>; first?: string } = $props();

	let code = $derived(first);
	let error = $state<string>();
	let looking = $state(false);
	let trail = $state.raw<Trail>();
	let depth = $state<Depth>('story');

	const DEPTHS: [Depth, string][] = [
		['story', 'Main steps'],
		['problems', 'Only problems'],
		['all', 'Everything']
	];

	async function look() {
		error = undefined;
		if (!diagnosticId(code)) {
			error = NOT_A_CODE;
			return;
		}
		looking = true;
		trail = undefined;
		try {
			trail = await api.trail(code);
			depth = 'story';
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			error = `That didn't work: ${e.message}`;
		} finally {
			looking = false;
		}
	}

	onMount(() => {
		if (first) void look();
	});

	const found = $derived(trail && 'found' in trail.steps ? trail.steps.found : undefined);
	const steps = $derived(found?.list ?? []);
	/** What was sent last says what they have now. */
	const latest = $derived(steps.at(0));
	const problems = $derived(steps.filter(isProblem).length);
	const days = $derived([...Map.groupBy(batches(atDepth(steps, depth)), (b) => dayOf(b.atMs))]);
	/** Firebase writes "Android (16)", and a version's build number like that too. */
	const plain = (s: string) =>
		s.replace(/ \((\d+)\)$/, (_, n: string) => (n.length > 2 ? '' : ` ${n}`));
	const platformOf = ({ platform }: Step) =>
		PLATFORMS.includes(platform as Platform) ? PLATFORM_NAMES[platform as Platform] : platform;
</script>

<div class="page">
	<header>
		<h1>Support</h1>
		<p>
			Every bug report has a support code. With it you see what that one app did and what went
			wrong, but not who has it.
		</p>
	</header>

	<form
		class="sheet"
		onsubmit={(e) => {
			e.preventDefault();
			void look();
		}}
	>
		<Input
			label="Support code"
			icon={IconCode}
			bind:value={code}
			placeholder="ABCDE-12345"
			autocapitalize="characters"
			maxlength={24}
			{error}
		/>
		<Button type="submit" variant="primary" disabled={looking || !code.trim()}>
			{looking ? 'Looking…' : 'Look it up'}
		</Button>
	</form>

	{#if trail}
		<section class="found" aria-label="What was found for {trail.code}">
			<div class="about">
				<h2 class="figures">{trail.code}</h2>
				{#if latest}
					<p>
						{platformOf(latest)}, version {latest.app}. Last heard from {when(latest.atMs)}.
						{#if problems > 0}
							<span class="problems">{count(problems, 'problem')}</span> among the last
							{steps.length.toLocaleString('en-GB')} things it sent.
						{:else}
							No problem among the last {steps.length.toLocaleString('en-GB')} things it sent.
						{/if}
					</p>
				{:else if 'problem' in trail.steps}
					<p class="bad" role="alert">What it did can't be shown: {trail.steps.problem}.</p>
				{:else}
					<p>
						Nothing was sent with this code in the last 90 days. Check it once more; or this person
						doesn't share usage data.
					</p>
				{/if}
			</div>

			<div>
				<h3>Crashes and errors it reported</h3>
				{#if 'problem' in trail.crashes}
					<p>Nobody could look, so there may be some: {trail.crashes.problem}.</p>
				{:else if trail.crashes.found.length === 0}
					<p>None in the last 89 days.</p>
				{:else}
					<ul role="list" class="sheet crashes">
						{#each trail.crashes.found as crash, i (i)}
							<li>
								<b>{crash.title}</b>
								<p>{crash.subtitle}</p>
								<p class="small">
									{CRASH_NAMES[crash.type]}, {fullDate(crash.atMs)} on {crash.device},
									{plain(crash.system)}, version {plain(crash.app)}
									{#if crash.url}
										<a href={crash.url} target="_blank" rel="external noreferrer">
											In Firebase <IconOut aria-hidden="true" />
										</a>
									{/if}
								</p>
							</li>
						{/each}
					</ul>
				{/if}
			</div>

			{#if steps.length > 0}
				<div>
					<div class="depths">
						<h3>What it did</h3>
						<div role="group" aria-label="How much to show">
							{#each DEPTHS as [value, name] (value)}
								<Button variant="quiet" pressed={depth === value} onclick={() => (depth = value)}>
									{name}
								</Button>
							{/each}
						</div>
					</div>
					<p class="small">
						The newest first. Times are when our server got it, a little after it happened. The app
						sends several things at once, so their order within a minute isn't sure.
					</p>
					{#each days as [day, some] (day)}
						<h4>{day}</h4>
						<ol role="list" class="sheet">
							{#each some as batch, i (i)}
								<li class="batch">
									<time class="figures" datetime={new Date(batch.atMs).toISOString()}>
										{clockTime(batch.atMs)}
									</time>
									<ul role="list">
										{#each batch.steps as step, n (n)}
											{@const { what, how } = describe(step)}
											<li class={{ bad: isProblem(step) }}>
												{#if isProblem(step)}<IconProblem aria-label="Problem" />{/if}
												<span class="what">{what}</span>
												<span class="how">{how}</span>
											</li>
										{/each}
									</ul>
								</li>
							{/each}
						</ol>
					{:else}
						<p>{depth === 'problems' ? 'Nothing went wrong.' : 'Only requests; see everything.'}</p>
					{/each}
					{#if found?.more}
						<p class="small">There is more before this, but only the newest 500 are shown.</p>
					{/if}
				</div>
			{/if}
		</section>
	{/if}
</div>

{#snippet preview()}
	{#each ['', DEMO_CODE, 'ABCDE-12345'] as one (one)}
		<div style="margin-inline: -24px; padding: 24px; background: var(--bg)">
			<Self api={demoApi()} first={one} />
		</div>
	{/each}
{/snippet}

<style>
	.page {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 20px;
		inline-size: min(860px, 100%);
		margin-inline: auto;
	}

	h1 {
		font: var(--type-title-l);
	}

	h2 {
		font: var(--type-title-m);
	}

	h3 {
		margin-inline-start: 4px;
		font: var(--type-title-s);
	}

	h4 {
		margin: 14px 0 8px 4px;
		color: var(--text-muted);
		font: var(--type-ui-strong);
	}

	p {
		color: var(--text-muted);
		font: var(--type-ui);
		overflow-wrap: anywhere;
		text-wrap: pretty;
	}

	header p {
		max-inline-size: 62ch;
		margin-block-start: 4px;
	}

	.sheet {
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1);
	}

	form {
		display: grid;
		grid-template-columns: minmax(0, 320px) auto;
		align-items: start;
		justify-content: start;
		gap: 12px;
		padding: 18px 20px 20px;
	}

	/* Level with the field, below its label. */
	form > :global(button) {
		margin-block-start: 23px;
		min-block-size: 40px;
	}

	.found {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 28px;
		margin-block-start: 8px;
	}

	.about {
		margin-inline-start: 4px;
	}

	.about p {
		margin-block-start: 4px;
	}

	.problems,
	.bad {
		color: var(--danger);
	}

	h3 + p {
		margin: 4px 0 0 4px;
	}

	.small {
		font: var(--type-meta);
	}

	.crashes {
		margin-block-start: 10px;
		padding: 4px 20px;
	}

	.crashes li {
		padding-block: 12px;
	}

	.crashes li + li,
	.batch + .batch {
		border-block-start: 1px solid var(--border);
	}

	b {
		font: var(--type-ui-strong);
		overflow-wrap: anywhere;
	}

	a {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		margin-inline-start: 6px;
		color: var(--text);
		text-underline-offset: 3px;
	}

	.depths {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 6px 20px;
	}

	.depths > div {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}

	.depths + p {
		margin: 6px 0 0 4px;
	}

	ol {
		padding: 4px 20px;
	}

	.batch {
		display: grid;
		grid-template-columns: 48px minmax(0, 1fr);
		gap: 8px;
		padding-block: 9px;
	}

	time {
		color: var(--text-muted);
		font: var(--type-ui);
	}

	.batch li {
		display: flex;
		flex-wrap: wrap;
		gap: 0 10px;
		padding-block: 1px;
		font: var(--type-ui);
	}

	.batch li > :global(svg) {
		align-self: center;
		inline-size: 18px;
		block-size: 18px;
	}

	.what {
		overflow-wrap: anywhere;
	}

	.how {
		color: var(--text-muted);
	}

	li.bad,
	.bad .how {
		color: var(--danger);
	}

	@media (max-width: 480px) {
		form {
			grid-template-columns: minmax(0, 1fr);
		}

		form > :global(button) {
			margin-block-start: 0;
		}
	}
</style>
