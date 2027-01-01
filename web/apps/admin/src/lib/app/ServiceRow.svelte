<script lang="ts">
	import type { ServiceReport, Tally } from '@mybicocca/lab-server/protocol';
	import IconOpen from '~icons/material-symbols/keyboard-arrow-down';
	import Fold from '#lib/ui/Fold.svelte';
	import { clockTime, dayOf, fullDate } from '#lib/when.ts';
	import { everyDay, everyHour, lastDay, sum, type State } from './health.ts';
	import HealthBadge from './HealthBadge.svelte';
	import Strip from './Strip.svelte';
	import { count, duration, outcomeText, percent, serviceName, serviceUse } from './words.ts';

	interface Props {
		report: ServiceReport;
		state: State;
		open?: boolean;
	}

	let { report, state: now, open = $bindable(false) }: Props = $props();
	const { health, sinceMs, recent } = $derived(now);

	const HOURS = 48;
	const DAYS = 30;
	const DAY_MS = 86_400_000;

	const id = $props.id();
	const name = $derived(serviceName(report.service));
	const use = $derived(serviceUse(report.service));
	const day = $derived(sum(lastDay(report)));
	const since = $derived(
		sinceMs && (Date.now() - sinceMs < DAY_MS ? clockTime(sinceMs) : fullDate(sinceMs))
	);
	const status = $derived(
		{
			works: 'Works',
			quiet: 'Nobody asked it in the last two hours',
			troubled: `Failing since ${since}: ${percent(recent.failed, recent.all)} of requests`,
			down: `Failing since ${since}: ${percent(recent.failed, recent.all)} of requests`
		}[health]
	);

	const hourOf = (t: Tally) => {
		const at = t.at as number;
		return `${dayOf(at)}, ${clockTime(at)} to ${clockTime(at + 3_600_000)}`;
	};
	const dayName = (t: Tally) => dayOf(Date.parse(`${t.at}T12:00:00Z`));
</script>

<li class={health}>
	<HealthBadge {health} />
	<div class="name">
		<h2>{name}</h2>
		<p class={health}>{status}</p>
	</div>
	<div class="hours">
		<Strip
			tallies={everyHour(report.hours, HOURS)}
			nameOf={hourOf}
			label="{name}, failed requests by hour: {percent(day.failed, day.all)} in the last day"
			ends={['2 days ago', 'now']}
		/>
	</div>
	<dl class="figures">
		<div>
			<dt>failed in 24 h</dt>
			<dd>{percent(day.failed, day.all)}</dd>
		</div>
		<div>
			<dt>usual time</dt>
			<dd>{report.medianMs === null ? '–' : duration(report.medianMs)}</dd>
		</div>
	</dl>
	<button
		aria-expanded={open}
		aria-controls={id}
		aria-label="More about {name}"
		onclick={() => (open = !open)}
	>
		<IconOpen aria-hidden="true" />
	</button>
	<div class="fold">
		<Fold {open} {id}>
			<div class="more">
				<div>
					{#if use}<p>{use}.</p>{/if}
					{#if report.faults.length > 0}
						<p>
							In the last 24 hours, {count(day.failed, 'request')} of
							{day.all.toLocaleString('en-GB')} failed:
						</p>
						<ul role="list">
							{#each report.faults as f (f.outcome)}
								<li>
									<b class="figures">{f.count.toLocaleString('en-GB')}</b>
									{outcomeText(f.outcome)}
								</li>
							{/each}
						</ul>
					{:else}
						<p>
							In the last 24 hours, none of {count(day.all, 'request')} failed.
						</p>
					{/if}
				</div>
				<Strip
					tallies={everyDay(report.days, DAYS)}
					nameOf={dayName}
					label="{name}, failed requests by day for a month"
					ends={['30 days ago', 'today']}
				/>
			</div>
		</Fold>
	</div>
</li>

<style>
	li:has(> .fold) {
		display: grid;
		grid-template-columns: 40px minmax(170px, 1fr) minmax(0, 380px) 176px 36px;
		align-items: center;
		gap: 0 18px;
		padding: 12px 14px 12px 16px;
	}

	/* A tint says where to look; it stays in its place. */
	li.down:has(> .fold) {
		background: linear-gradient(100deg, #4a1c0f, #26110e 70%);
	}

	li.troubled:has(> .fold) {
		background: linear-gradient(100deg, #37280d, #20130f 70%);
	}

	h2 {
		font: var(--type-ui-strong);
	}

	p,
	.more li {
		color: var(--text-muted);
		font: var(--type-ui);
		text-wrap: pretty;
	}

	.name p {
		font: var(--type-meta);
	}

	p.troubled {
		color: var(--warning);
	}

	p.down {
		color: var(--danger);
	}

	dl {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 12px;
	}

	dl > div {
		display: flex;
		flex-direction: column-reverse;
	}

	dt {
		color: var(--text-muted);
		font: var(--type-meta);
		white-space: nowrap;
	}

	dd,
	b {
		color: var(--text);
		font: var(--type-ui-strong);
	}

	button {
		display: grid;
		place-items: center;
		block-size: 36px;
		border-radius: 18px;
		color: var(--text-muted);
		transition:
			border-radius var(--spatial-fast),
			background-color var(--effects-fast);
	}

	button:hover {
		background: var(--surface-hover);
		color: var(--text);
	}

	button:active,
	button[aria-expanded='true'] {
		border-radius: 11px;
	}

	button > :global(svg) {
		inline-size: 22px;
		block-size: 22px;
		transition: rotate var(--spatial-fast);
	}

	button[aria-expanded='true'] > :global(svg) {
		rotate: 180deg;
	}

	.fold {
		grid-column: 2 / -1;
	}

	.more {
		display: grid;
		grid-template-columns: minmax(170px, 1fr) minmax(0, 380px) 212px;
		align-items: start;
		gap: 18px;
		padding-block: 14px 6px;
	}

	.more ul {
		margin-block-start: 2px;
	}

	@media (max-width: 960px) {
		li:has(> .fold) {
			grid-template-columns: 40px minmax(0, 1fr) auto 36px;
			gap: 10px 14px;
		}

		.hours {
			grid-area: 2 / 2 / auto / -1;
		}

		.more {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	@media (max-width: 560px) {
		dl {
			grid-row: 3;
			grid-column: 2 / -1;
			justify-content: start;
			grid-template-columns: auto auto;
			gap: 24px;
		}

		button {
			grid-area: 1 / 4;
		}

		.name {
			grid-column: 2 / 4;
		}
	}

	@media (pointer: coarse) {
		button {
			block-size: 44px;
		}
	}
</style>
