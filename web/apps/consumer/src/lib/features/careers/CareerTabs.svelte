<script lang="ts">
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import type { ResolvedPathname } from '$app/types';
	import { navigating, page } from '$app/state';
	import { CAREER_PARAM, careerInView } from '#lib/data/careerInView.svelte.ts';
	import {
		careerFromParam,
		careerParam,
		careerShortLabels,
		isOpenCareer,
		orderedCareers
	} from '#lib/data/careers.ts';
	import type { Career } from '#lib/data/account.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { reducedMotion } from '#lib/ui/media.ts';
	import { internalHref } from '#lib/ui/types.ts';

	interface Props {
		/** The career shown. */
		career: Career;
		/**
		 * The page the tabs link to, with each career's `?carriera=`: the root of the section,
		 * so switching leaves any page open inside it. Without it the tabs are buttons.
		 */
		base?: string;
		/** Things to do in each career, on the tabs of the others (an outcome to decide, say). */
		counts?: ReadonlyMap<number, number>;
		/** Button tabs: the student picked another career. */
		onselect?: (career: Career) => void;
	}

	let { career, base, counts, onselect }: Props = $props();

	const id = $props.id();
	const careers = $derived(orderedCareers(session.current?.account.careers ?? []));
	const labels = $derived(careerShortLabels(careers));
	const items = $derived(
		careers.map((item) => {
			const count = item.id === career.id ? undefined : counts?.get(item.id);
			return {
				career: item,
				value: String(item.id),
				label: labels.get(item.id) ?? '',
				closed: !isOpenCareer(item),
				href:
					base === undefined
						? undefined
						: (`${base}?${CAREER_PARAM}=${careerParam(item, careers)}` as ResolvedPathname),
				count: count ? count : undefined
			};
		})
	);
	const links = $derived(base !== undefined);
	const activeValue = $derived(String(career.id));

	let rail = $state<HTMLElement>();
	let track = $state<HTMLElement>();
	let x = $state(0);
	let w = $state(0);
	let measured = $state(false);
	let ready = $state(false);
	let fadeStart = $state(false);
	let fadeEnd = $state(false);

	function updateFade() {
		if (!rail) {
			fadeStart = false;
			fadeEnd = false;
			return;
		}
		const maxScroll = rail.scrollWidth - rail.clientWidth;
		fadeStart = rail.scrollLeft > 2;
		fadeEnd = maxScroll > 2 && rail.scrollLeft < maxScroll - 2;
	}

	/* Scroll the current pill into view inside an overflowing rail without moving the page. */
	function reveal(left: number, width: number) {
		if (!rail || rail.scrollWidth <= rail.clientWidth) return;
		const margin = 20;
		const start = rail.scrollLeft;
		const end = start + rail.clientWidth;
		const target =
			left - margin < start
				? Math.max(0, left - margin)
				: left + width + margin > end
					? left + width + margin - rail.clientWidth
					: start;
		if (target === start) return;
		const smooth = ready && !reducedMotion.current;
		rail.scrollTo({ left: target, behavior: smooth ? 'smooth' : 'instant' });
	}

	/* Measure the active pill's offset and width inside the track so the sliding thumb follows it. */
	$effect(() => {
		if (!track || !rail) return;
		const current = activeValue;
		void items;
		const measure = () => {
			updateFade();
			const active = track?.querySelector<HTMLElement>(`[data-value="${CSS.escape(current)}"]`);
			if (!active || active.offsetWidth === 0) return;
			x = active.offsetLeft;
			w = active.offsetWidth;
			measured = true;
			reveal(x, w);
			if (!ready) requestAnimationFrame(() => (ready = true));
		};
		const observer = new ResizeObserver(measure);
		observer.observe(track);
		observer.observe(rail);
		return () => observer.disconnect();
	});

	function select(picked: Career) {
		if (picked.id === career.id) return;
		onselect?.(picked);
	}

	function keydown(event: KeyboardEvent) {
		if (links) return;
		const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
		if (!keys.includes(event.key)) return;
		event.preventDefault();
		const i = items.findIndex((item) => item.value === activeValue);
		const last = items.length - 1;
		const next =
			event.key === 'Home'
				? 0
				: event.key === 'End'
					? last
					: event.key === 'ArrowRight'
						? (i + 1) % items.length
						: (i - 1 + items.length) % items.length;
		const target = items[next];
		select(target.career);
		track?.querySelector<HTMLElement>(`[data-value="${CSS.escape(target.value)}"]`)?.focus();
	}

	/*
	 * The career in view changed elsewhere (in the Profile, over this page): an address that names
	 * another career is brought in line once the Profile is closed, since moving the page under
	 * it would close it.
	 */
	$effect(() => {
		const account = session.active;
		const inView = account && careerInView.of(account);
		const overlaid = (page.state as { profile?: unknown }).profile !== undefined;
		const named = careerFromParam(page.url.searchParams.get(CAREER_PARAM), careers);
		if (base === undefined || inView === undefined || overlaid || named === undefined) return;
		/* Only on its own page, and not while a link is being followed: its address decides. */
		if (navigating.to !== null || page.url.pathname !== base) return;
		if (named.id === inView.id) return;
		untrack(() => {
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- `base` is a resolved path
			void goto(`${base}?${CAREER_PARAM}=${careerParam(inView, careers)}`, {
				replace: true,
				reset: false
			});
		});
	});
</script>

{#snippet inner(item: (typeof items)[number])}
	<span class="label">{item.label}</span>
	{#if item.closed}
		<span class="state">{m.common_career_closed()}</span>
	{/if}
	{#if item.count !== undefined}
		<span class="count">{item.count}</span>
	{/if}
{/snippet}

{#if careers.length > 1}
	<div class={['careers', { measured, ready }]}>
		<div
			class={['rail', { 'fade-start': fadeStart, 'fade-end': fadeEnd }]}
			bind:this={rail}
			onscroll={updateFade}
		>
			{#if links}
				<nav aria-label={m.common_careers_label()}>
					<ul class="track" role="list" bind:this={track} style:--x="{x}px" style:--w="{w}px">
						<li class="thumb" aria-hidden="true"></li>
						{#each items as item (item.value)}
							<li class="item">
								<a
									class={['tab', { active: item.value === activeValue }]}
									href={internalHref(item.href)}
									data-value={item.value}
									aria-current={item.value === activeValue ? 'page' : undefined}
								>
									{@render inner(item)}
								</a>
							</li>
						{/each}
					</ul>
				</nav>
			{:else}
				<div
					class="track"
					role="tablist"
					aria-label={m.common_careers_label()}
					tabindex="-1"
					bind:this={track}
					style:--x="{x}px"
					style:--w="{w}px"
					onkeydown={keydown}
				>
					<span class="thumb" aria-hidden="true"></span>
					{#each items as item (item.value)}
						<button
							type="button"
							class={['tab', { active: item.value === activeValue }]}
							role="tab"
							id="{id}-tab-{item.value}"
							data-value={item.value}
							aria-selected={item.value === activeValue}
							tabindex={item.value === activeValue ? 0 : -1}
							onclick={() => select(item.career)}
						>
							{@render inner(item)}
						</button>
					{/each}
				</div>
			{/if}
		</div>
	</div>
{/if}

<style>
	.careers {
		min-inline-size: 0;
		inline-size: fit-content;
		max-inline-size: 100%;
		border: 1px solid light-dark(var(--hairline), var(--hairline-strong));
		border-radius: var(--r-pill);
		background: light-dark(
			var(--surface-sunken),
			color-mix(in oklch, var(--surface-sunken) 78%, var(--surface))
		);
	}

	.rail {
		display: flex;
		overflow-x: auto;
		scrollbar-width: none;
		overscroll-behavior-x: contain;
		border-radius: inherit;
	}

	.rail > * {
		flex: none;
	}

	.rail nav {
		display: flex;
	}

	.rail.fade-start {
		mask-image: linear-gradient(to right, transparent, black 20px);
	}

	.rail.fade-end {
		mask-image: linear-gradient(to right, black calc(100% - 20px), transparent);
	}

	.rail.fade-start.fade-end {
		mask-image: linear-gradient(
			to right,
			transparent,
			black 20px,
			black calc(100% - 20px),
			transparent
		);
	}

	.track {
		--pad: 3px;
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 2px;
		padding: var(--pad);
		margin: 0;
		border-radius: var(--r-pill);
		list-style: none;
		vertical-align: top;
		isolation: isolate;
	}

	.item {
		display: flex;
	}

	.thumb {
		position: absolute;
		inset-block: var(--pad);
		inset-inline-start: 0;
		inline-size: var(--w);
		border-radius: var(--r-pill);
		background: light-dark(var(--container), var(--c4));
		box-shadow:
			inset 0 0 0 1px
				light-dark(
					color-mix(in oklch, var(--accent) 18%, transparent),
					color-mix(in oklch, var(--accent) 32%, transparent)
				),
			var(--inner-light),
			0 1px 2px color-mix(in oklch, var(--shadow-color) 10%, transparent);
		transform: translateX(var(--x));
		pointer-events: none;
		z-index: -1;
		opacity: 0;
	}

	.measured .thumb {
		opacity: 1;
	}

	.ready .thumb {
		transition:
			transform var(--dur-spring) var(--spring-standard),
			inline-size var(--dur-spring) var(--spring-standard);
	}

	@media (prefers-reduced-motion: reduce) {
		.ready .thumb {
			transition: none;
		}
	}

	.tab {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-block-size: 32px;
		padding-inline: 12px;
		border-radius: var(--r-pill);
		color: light-dark(
			var(--text-muted),
			color-mix(in oklch, var(--text-muted) 86%, var(--text-subtle))
		);
		font: var(--type-ui);
		text-decoration: none;
		white-space: nowrap;
		user-select: none;
		touch-action: manipulation;
		transition: color var(--dur-fast) var(--ease-out);
	}

	@media (pointer: coarse) {
		.tab {
			min-block-size: 36px;
		}
	}

	.careers:not(.measured) .tab.active {
		background: light-dark(var(--container), var(--c4));
		box-shadow:
			inset 0 0 0 1px
				light-dark(
					color-mix(in oklch, var(--accent) 18%, transparent),
					color-mix(in oklch, var(--accent) 32%, transparent)
				),
			var(--inner-light),
			0 1px 2px color-mix(in oklch, var(--shadow-color) 10%, transparent);
	}

	@media (hover: hover) {
		.tab:hover {
			color: var(--text);
			transition-duration: 0s;
		}
	}

	.tab.active,
	.tab.active:hover {
		color: var(--on-container);
		font-weight: 600;
	}

	.tab:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: -2px;
	}

	/* Darker than the muted ink: it sits on its own tint, over the sunken rail. */
	.state {
		padding: 1px 6px;
		border-radius: var(--r-pill);
		background: light-dark(
			color-mix(in oklch, var(--text) 8%, transparent),
			color-mix(in oklch, var(--text) 12%, transparent)
		);
		color: color-mix(in oklch, var(--text-muted) 75%, var(--text));
		font: var(--type-label);
		font-size: 0.6875rem;
		font-weight: 500;
		line-height: 1.35;
	}

	.tab.active .state {
		background: color-mix(in oklch, var(--on-container) 14%, transparent);
		color: var(--on-container);
		opacity: 0.9;
	}

	/*
	 * Without color-mix() (Chrome before 111, Safari before 16.2) the darker ink is invalid once its
	 * variables are in, and the pill would take the tab's colour: the full ink instead.
	 */
	@supports not (color: color-mix(in oklch, red, red)) {
		.state {
			color: var(--text);
		}
	}

	@media (width < 600px) {
		.tab {
			gap: 5px;
			padding-inline: 10px;
			font-size: 0.8125rem;
		}

		.state {
			padding: 1px 5px;
			font-size: 0.65625rem;
		}
	}

	.count {
		min-inline-size: 18px;
		padding-inline: 5px;
		border-radius: var(--r-pill);
		background: var(--container);
		color: var(--on-container);
		font: var(--type-label);
		font-size: 0.6875rem;
		font-variant-numeric: tabular-nums;
		text-align: center;
		line-height: 18px;
	}
</style>
