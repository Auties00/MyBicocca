<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import { resolve } from '$app/paths';
	import IconGo from '~icons/material-symbols/arrow-forward';
	import IconApproval from '~icons/material-symbols/back-hand-outline';
	import IconBattery from '~icons/material-symbols/battery-alert-outline';
	import IconCrash from '~icons/material-symbols/bolt-outline';
	import IconClash from '~icons/material-symbols/call-merge';
	import IconDoubled from '~icons/material-symbols/content-copy-outline';
	import IconPerson from '~icons/material-symbols/person-add-outline';
	import IconService from '~icons/material-symbols/power-plug-off-outline';
	import IconPull from '~icons/material-symbols/pull-request-outline';
	import IconUnknown from '~icons/material-symbols/question-mark';
	import IconQuiet from '~icons/material-symbols/sensors-off';
	import ShapeBadge from '#lib/ui/ShapeBadge.svelte';
	import type { SHAPES } from '#lib/ui/shapes.ts';
	import Frame from '#lib/ui/Frame.svelte';
	import Rolling from '#lib/ui/Rolling.svelte';
	import Ghost from '#lib/ui/Ghost.svelte';
	import type { News } from './news.ts';
	import Self from './NewsCard.svelte';

	interface Props {
		news: readonly News[];
		/** What nobody could look at, so something may be wrong there, and why. */
		unknown?: readonly (readonly [what: string, why: string])[];
		/** Not everything has answered yet, so nothing to say doesn't mean that all is well. */
		waiting?: boolean;
	}

	/** What waits for a person. Without anything to say it isn't there at all. */
	let { news, unknown = [], waiting = false }: Props = $props();

	type Shape = keyof typeof SHAPES;
	/** Two shapes where several of a kind often stand next to each other. */
	const KINDS: Record<News['about'], { icon: typeof IconGo; shapes: Shape[]; bad?: true }> = {
		service: { icon: IconService, shapes: ['softBurst'], bad: true },
		crash: { icon: IconCrash, shapes: ['cookie4'], bad: true },
		pull: { icon: IconPull, shapes: ['cookie4', 'clover4'], bad: true },
		doubled: { icon: IconDoubled, shapes: ['flower'], bad: true },
		battery: { icon: IconBattery, shapes: ['pentagon'] },
		quiet: { icon: IconQuiet, shapes: ['cookie9'] },
		clash: { icon: IconClash, shapes: ['clover8'] },
		approval: { icon: IconApproval, shapes: ['puffyDiamond', 'cookie6'] },
		person: { icon: IconPerson, shapes: ['sunny'] },
		photo: { icon: IconGo, shapes: ['cookie9'] },
		wall: { icon: IconGo, shapes: ['cookie9'] }
	};
	const shapeOf = (n: News, i: number) => {
		const { shapes } = KINDS[n.about];
		const before = news.slice(0, i).filter((m) => m.about === n.about).length;
		return shapes[before % shapes.length];
	};
	/** They come sorted by how much hangs on them. */
	const worst = $derived(news.length > 1 ? news.findIndex((n) => KINDS[n.about].bad) : -1);
	const all = $derived(news.length + unknown.length);
</script>

{#if all > 0}
	<Frame look="news" aria-labelledby="news">
		<div class="news">
			<div class="head">
				<ShapeBadge shape="sunny" size={30}>
					{#if news.length > 0}<span class="figures"><Rolling text={`${news.length}`} /></span
						>{:else}<span>?</span>{/if}
				</ShapeBadge>
				<h2 id="news">Needs attention</h2>
			</div>
			<ul role="list" style:--columns={all === 4 ? 2 : Math.min(3, all)}>
				{#each news as n, i (i)}
					{@const { icon, bad } = KINDS[n.about]}
					<li>
						<a href="{resolve(n.page)}{n.hash}" class={{ bad, worst: i === worst }}>
							<ShapeBadge shape={shapeOf(n, i)} {icon} />
							<span class="text">
								<span class="what">
									{#if i === worst}<span class="sr-only">Most urgent:</span>{/if}
									<b>{n.text}</b><IconGo aria-hidden="true" /></span
								>
								<span class="detail">{n.detail}</span>
							</span>
						</a>
					</li>
				{/each}
				{#each unknown as [what, why] (what)}
					<li class="unknown">
						<ShapeBadge shape="cookie6" icon={IconUnknown} />
						<span class="text">
							<b>{what} can't be checked</b>
							<span class="detail">{why}</span>
						</span>
					</li>
				{/each}
			</ul>
		</div>
	</Frame>
{:else if waiting}
	<Frame look="news" aria-labelledby="news">
		<div class="news">
			<div class="head"><h2 id="news">Checking everything</h2></div>
			<Ghost label="Looking for what needs attention" height={62} />
		</div>
	</Frame>
{/if}

{#snippet preview()}
	{@const some = [
		['service', 'EasyStaff often fails', "38% of the app's requests to it, since 09:15"],
		['approval', "The checks of #25 wait for someone's approval", 'chore: retake the screenshots'],
		[
			'approval',
			"The checks of #24 wait for someone's approval",
			'feat: a title that goes on and on'
		],
		['battery', '2 beacons have a low battery', 'B2 and B7 in Demo'],
		['person', "Grace can't open anything yet", 'They are new and have no tag']
	] as const}
	{#each [5, 4, 2, 1, 0] as many (many)}
		<Self
			news={some
				.slice(0, many)
				.map(([about, text, detail]) => ({ about, text, detail, page: '/(site)/pulls', hash: '' }))}
			unknown={many < 2 ? [['The crashes', "Google didn't answer"]] : []}
		/>
	{/each}
	<Self news={[]} waiting />
{/snippet}

<style>
	.news {
		display: flex;
		align-items: center;
		gap: 14px;
		margin: -4px;
	}

	.head {
		display: flex;
		flex: none;
		align-items: center;
		gap: 10px;
		padding-inline: 8px;
	}

	h2 {
		color: var(--on-container);
		font: var(--type-title-s);
		font-size: 0.9375rem;
	}

	ul {
		display: grid;
		flex: 1;
		grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
		gap: 10px;
		min-inline-size: 0;
	}

	a,
	.unknown {
		display: flex;
		align-items: center;
		gap: 12px;
		min-block-size: 62px;
		padding: 10px 14px;
		border: 1px solid #431e27;
		border-radius: 16px;
		background: #2c131ad9;
		color: var(--text-muted);
		text-decoration: none;
		transition:
			background-color 160ms,
			border-color 160ms;
	}

	a {
		--shape: var(--warning-container);
		--ink: var(--on-warning-container);
	}

	a.bad {
		--shape: var(--danger-container);
		--ink: var(--danger);
	}

	/* Only its colours: it stays as large as the others, and where it was. */
	a.worst {
		--shape: var(--danger-solid);
		--ink: var(--on-danger-container);
		border-color: color-mix(in srgb, var(--danger-solid) 55%, transparent);
		background: color-mix(in srgb, var(--danger-container) 62%, var(--surface));
		color: color-mix(in srgb, var(--text) 82%, transparent);
	}

	.unknown {
		--shape: var(--surface-hover);
		--ink: var(--text-muted);
	}

	.text {
		display: grid;
		gap: 2px;
		min-inline-size: 0;
	}

	.what {
		display: flex;
		align-items: center;
		gap: 6px;
		min-inline-size: 0;
	}

	b,
	.detail {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.what > :global(svg) {
		flex: none;
		inline-size: 17px;
		block-size: 17px;
		color: var(--accent-text);
		transition: translate 180ms cubic-bezier(0.2, 0.8, 0.2, 1);
	}

	@media (hover: hover) {
		a:hover {
			border-color: #5e2937;
			background: #361820;
		}

		a.worst:hover {
			border-color: var(--danger-solid);
			background: color-mix(in srgb, var(--danger-container) 80%, var(--surface));
		}

		a:hover .what > :global(svg) {
			translate: 3px 0;
		}
	}

	@media (max-width: 1180px) {
		.news {
			display: grid;
			gap: 10px;
		}
	}

	@media (max-width: 760px) {
		ul {
			grid-template-columns: minmax(0, 1fr);
		}

		/* There is no room for a whole sentence in a line. */
		b {
			white-space: normal;
			text-wrap: pretty;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.what > :global(svg) {
			transition: none;
		}
	}
</style>
