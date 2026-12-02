<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import IconBookOpen from '~icons/ph/book-open-text';
	import IconBriefcase from '~icons/ph/briefcase';
	import IconCalendar from '~icons/ph/calendar-blank';
	import IconForkKnife from '~icons/ph/fork-knife';
	import IconGraduationCap from '~icons/ph/graduation-cap';
	import IconHeart from '~icons/ph/heart-fill';
	import IconLockSimpleFill from '~icons/ph/lock-simple-fill';
	import IconMapTrifold from '~icons/ph/map-trifold';
	import IconPlayCircle from '~icons/ph/play-circle';
	import IconStar from '~icons/ph/star-fill';
	import Wordmark from '#lib/ui/Wordmark.svelte';
	import OnboardingDeviceFrame from './OnboardingDeviceFrame.svelte';

	export type PreviewSceneKind =
		'welcome' | 'esse3' | 'elearning' | 'affluences' | 'mensa' | 'protection' | 'complete';

	interface Props {
		scene: PreviewSceneKind;
		/** Compact Carta emblem used in AddAccount mode instead of full web previews. */
		iconOnly?: boolean;
	}

	let { scene, iconOnly = false }: Props = $props();

	let tick = $state(0);

	onMount(() => {
		const timer = setInterval(() => {
			tick = (tick + 1) % 6;
		}, 2600);
		return () => clearInterval(timer);
	});

	const welcomeTab = $derived<'calendar' | 'elearning'>(tick % 3 === 2 ? 'elearning' : 'calendar');
	const elearningFavOnly = $derived(tick % 2 === 1);
	const mensaLiked = $derived(tick % 2 === 1);
	const completeAlt = $derived(tick % 2 === 1);
	const completeHydrated = $derived(tick > 0);

	const activeNav = $derived.by(() => {
		switch (scene) {
			case 'welcome':
				return welcomeTab;
			case 'elearning':
				return 'elearning';
			case 'esse3':
			case 'affluences':
			case 'mensa':
				return 'services';
			default:
				return 'calendar';
		}
	});

	const navItems = [
		{ id: 'calendar', label: 'Calendario', icon: IconCalendar },
		{ id: 'elearning', label: 'E-learning', icon: IconGraduationCap },
		{ id: 'map', label: 'Mappa', icon: IconMapTrifold },
		{ id: 'services', label: 'Servizi', icon: IconBriefcase }
	] as const;
</script>

{#snippet appShell(content: Snippet, navKey: string)}
	<div class="web-shell">
		<aside class="web-nav">
			<div class="brand-row">
				<Wordmark size={16} />
			</div>
			<div class="nav-list">
				{#each navItems as item (item.id)}
					{@const NavIcon = item.icon}
					<span class={['nav-link', { active: navKey === item.id }]}>
						<NavIcon aria-hidden="true" />
						<span class="nav-label">{item.label}</span>
					</span>
				{/each}
			</div>
			<div class="nav-user">
				<span class="user-dot">MR</span>
				<span class="user-meta">
					<b translate="no">Marco Rossi</b>
					<small>Informatica</small>
				</span>
			</div>
		</aside>

		<div class="web-main">
			{@render content()}
		</div>
	</div>
{/snippet}

{#snippet calendarOverview(altDay: boolean, hydrated: boolean)}
	<div class="page-head">
		<div>
			<p class="eyebrow">Giugno 2026</p>
			<h2 class="serif-title">{altDay ? 'Venerdì 19' : 'Giovedì 18'}</h2>
		</div>
		<span class="mini-seg">
			<span class="mini-seg-item active">Giorno</span>
			<span class="mini-seg-item">Settimana</span>
		</span>
	</div>

	<div class="day-strip">
		{#each [['L', '15'], ['M', '16'], ['M', '17'], ['G', '18'], ['V', '19'], ['S', '20'], ['D', '21']] as [d, n], idx (n)}
			<span class={['day-pill', { active: altDay ? idx === 4 : idx === 3 }]}>
				<small>{d}</small>
				<b>{n}</b>
			</span>
		{/each}
	</div>

	<div class="cal-grid">
		<div class="timeline">
			<div class="now-line"></div>
			{#each altDay ? [['10:30 – 12:30', 'Algoritmi e Strutture', 'U14 · Aula T024', 7], ['14:30 – 16:30', 'Reti di Calcolatori', 'U7 · Aula 08', 3]] : [['09:30 – 11:30', 'Basi di Dati', 'U24 · Aula 02', 2], ['13:30 – 15:30', 'Sistemi Operativi', 'U7 · Lab 712', 5], ['16:00 – 17:30', 'Biblioteca Centrale', 'U6 · Posto B14', 6]] as [time, title, meta, slot] (title)}
				<div class={['slot-card', { skeleton: !hydrated }]} data-course={slot}>
					<span class="slot-time">{time}</span>
					<strong class="slot-title">{title}</strong>
					<span class="slot-meta">{meta}</span>
				</div>
			{/each}
		</div>

		<div class="side-panel desktop-only">
			<div class="carta-card compact">
				<span class="card-label">Media ponderata</span>
				<span class="serif-num">28,4</span>
				<div class="meter"><span style:width="68%"></span></div>
				<span class="card-foot">114 / 180 CFU</span>
			</div>
			<div class="carta-card compact">
				<span class="card-label">Prossimo appello</span>
				<strong class="card-strong">Basi di Dati</strong>
				<span class="card-foot">26 giugno · 09:00</span>
			</div>
		</div>
	</div>
{/snippet}

{#snippet elearningOverview(favOnly: boolean)}
	<div class="page-head">
		<div>
			<p class="eyebrow">A.A. 2025/2026</p>
			<h2 class="serif-title">E-learning</h2>
		</div>
		<span class="mini-seg">
			<span class={['mini-seg-item', { active: !favOnly }]}>Tutti</span>
			<span class={['mini-seg-item', { active: favOnly }]}>Preferiti</span>
		</span>
	</div>

	<div class="course-grid">
		{#each favOnly ? [['Basi di Dati', 'E3101Q · 12 materiali', 2, true], ['Sistemi Operativi', 'E3101Q · 9 materiali', 5, true]] : [['Basi di Dati', 'E3101Q · 12 materiali', 2, true], ['Sistemi Operativi', 'E3101Q · 9 materiali', 5, true], ['Algoritmi e Strutture', 'E3101Q · 14 materiali', 7, false], ['Reti di Calcolatori', 'E3101Q · 8 materiali', 3, false]] as [title, meta, slot, fav] (title)}
			<div class="course-card" data-course={slot}>
				<span class="course-swatch"></span>
				<span class="course-info">
					<strong>{title}</strong>
					<small>{meta}</small>
				</span>
				{#if fav}<span class="star"><IconStar aria-hidden="true" /></span>{/if}
			</div>
		{/each}
	</div>
{/snippet}

{#if iconOnly}
	<div class="carta-emblem" aria-hidden="true">
		{#if scene === 'esse3'}
			<IconGraduationCap />
		{:else if scene === 'elearning'}
			<IconPlayCircle />
		{:else if scene === 'affluences'}
			<IconBookOpen />
		{:else}
			<IconForkKnife />
		{/if}
	</div>
{:else}
	<OnboardingDeviceFrame>
		{#if scene === 'welcome'}
			{#snippet body()}
				{#if welcomeTab === 'calendar'}
					{@render calendarOverview(false, true)}
				{:else}
					{@render elearningOverview(false)}
				{/if}
			{/snippet}
			{@render appShell(body, activeNav)}
		{:else if scene === 'esse3'}
			{#snippet body()}
				<div class="page-head">
					<div>
						<p class="eyebrow">Carriera</p>
						<h2 class="serif-title">Libretto</h2>
					</div>
					<span class="status-pill">In corso</span>
				</div>

				<div class="two-col">
					<div class="stack">
						<div class="student-badge">
							<div class="sb-top">
								<span>Università degli Studi</span>
								<strong>MyBicocca</strong>
							</div>
							<div class="sb-bottom">
								<strong translate="no">MARCO ROSSI</strong>
								<span>900123 · Informatica</span>
							</div>
						</div>

						<div class="kpi-pair">
							<div class="carta-card compact">
								<span class="card-label">Media</span>
								<span class="serif-num">28,4</span>
							</div>
							<div class="carta-card compact">
								<span class="card-label">CFU</span>
								<span class="serif-num sm">114<small>/180</small></span>
								<div class="meter"><span style:width="63%"></span></div>
							</div>
						</div>
					</div>

					<div class="stack">
						<div class="carta-card compact">
							<span class="card-label">Andamento voti</span>
							<svg viewBox="0 0 220 72" class="trend-svg">
								<defs>
									<linearGradient id="cartaTrendGrad" x1="0" y1="0" x2="0" y2="1">
										<stop offset="0%" stop-color="var(--accent)" stop-opacity="0.22" />
										<stop offset="100%" stop-color="var(--accent)" stop-opacity="0" />
									</linearGradient>
								</defs>
								<path
									d="M8 42 L42 48 L76 34 L110 18 L144 26 L178 16 L212 20 L212 68 L8 68 Z"
									fill="url(#cartaTrendGrad)"
								/>
								<polyline
									points="8,42 42,48 76,34 110,18 144,26 178,16 212,20"
									fill="none"
									stroke="var(--accent)"
									stroke-width="2.2"
									stroke-linecap="round"
									stroke-linejoin="round"
								/>
								{#each [[8, 42], [42, 48], [76, 34], [110, 18], [144, 26], [178, 16], [212, 20]] as [cx, cy] (cx)}
									<circle {cx} {cy} r="2.8" fill="var(--accent)" />
								{/each}
							</svg>
						</div>

						<div class="list-group desktop-only">
							<div class="list-row">
								<span>Algoritmi</span>
								<strong class="grade-chip gold">30L</strong>
							</div>
							<div class="list-row">
								<span>Basi di Dati</span>
								<strong class="grade-chip">29</strong>
							</div>
						</div>
					</div>
				</div>
			{/snippet}
			{@render appShell(body, 'services')}
		{:else if scene === 'elearning'}
			{#snippet body()}
				{@render elearningOverview(elearningFavOnly)}
			{/snippet}
			{@render appShell(body, 'elearning')}
		{:else if scene === 'affluences'}
			{#snippet body()}
				<div class="page-head">
					<div>
						<p class="eyebrow">Biblioteche · Edificio U6</p>
						<h2 class="serif-title">Biblioteca Centrale</h2>
					</div>
					<span class="status-pill ok">Aperta</span>
				</div>

				<div class="two-col">
					<div class="carta-card">
						<div class="crowd-head">
							<span class="card-label">Affluenza live</span>
							<span class="serif-num ok">34%</span>
						</div>
						<div class="crowd-bars">
							{#each [20, 34, 52, 68, 76, 62, 46, 28] as h, idx (idx)}
								<span class={['cbar', { now: idx === 1 }]} style:height={`${h}%`}></span>
							{/each}
						</div>
						<span class="card-foot">Fino alle 21:00 · 66 posti liberi</span>
					</div>

					<div class="stack">
						<div class="list-group">
							<div class="list-row">
								<span>Sala Lettura Nord</span>
								<b class="accent-val">42 liberi</b>
							</div>
							<div class="list-row">
								<span>Sala Silenziosa</span>
								<b class="accent-val">18 liberi</b>
							</div>
							<div class="list-row">
								<span>Tavoli Gruppo</span>
								<b class="accent-val">6 liberi</b>
							</div>
						</div>
						<span class="fake-btn">Prenota posto</span>
					</div>
				</div>
			{/snippet}
			{@render appShell(body, 'services')}
		{:else if scene === 'mensa'}
			{#snippet body()}
				<div class="page-head">
					<div>
						<p class="eyebrow">Fresh & Natural · U6</p>
						<h2 class="serif-title">Menù di oggi</h2>
					</div>
					<span class="mini-seg">
						<span class="mini-seg-item active">Primi</span>
						<span class="mini-seg-item">Secondi</span>
					</span>
				</div>

				<div class="two-col">
					<div class="list-group">
						{#each [['Pasta al pomodoro', 'Vegetariano · 4,50 €', true], ['Risotto allo zafferano', 'Senza glutine · 5,20 €', mensaLiked], ['Lasagne alla bolognese', 'Piatto del giorno · 5,80 €', false]] as [dish, meta, liked] (dish)}
							<div class="list-row">
								<span class="dish-col">
									<strong>{dish}</strong>
									<small>{meta}</small>
								</span>
								<span class={['heart', { liked }]}><IconHeart aria-hidden="true" /></span>
							</div>
						{/each}
					</div>

					<div class="carta-card desktop-only">
						<span class="card-label">Asporto veloce</span>
						<strong class="card-strong">Ritiro 12:30 – 13:00</strong>
						<span class="card-foot">Edificio U6 · Banco 2</span>
						<span class="fake-btn">Ordina asporto</span>
					</div>
				</div>
			{/snippet}
			{@render appShell(body, 'services')}
		{:else if scene === 'protection'}
			{#snippet body()}
				{@render calendarOverview(false, true)}
			{/snippet}
			<div class="locked-wrap">
				<div class="locked-bg">
					{@render appShell(body, 'calendar')}
				</div>
				<div class="locked-veil">
					<span class="lock-badge"><IconLockSimpleFill aria-hidden="true" /></span>
					<Wordmark size={16} />
					<div class="pin-dots">
						<span class="dot filled"></span>
						<span class="dot filled"></span>
						<span class="dot filled"></span>
						<span class={['dot', { filled: tick % 2 === 1 }]}></span>
					</div>
				</div>
			</div>
		{:else}
			{#snippet body()}
				{@render calendarOverview(completeAlt, completeHydrated)}
			{/snippet}
			{@render appShell(body, 'calendar')}
		{/if}
	</OnboardingDeviceFrame>
{/if}

<style>
	/* Restrained Carta emblem matching CareerPicker.svelte for AddAccount mode */
	.carta-emblem {
		display: grid;
		place-items: center;
		inline-size: 56px;
		block-size: 56px;
		border-radius: var(--r-md);
		background: var(--container);
		color: var(--accent-text);
		box-shadow: var(--inner-light);
	}

	.carta-emblem :global(svg) {
		inline-size: 28px;
		block-size: 28px;
	}

	/* Adaptive Carta Web Shell (Phone < 340px, Desktop Window >= 340px) */
	.web-shell {
		position: relative;
		display: grid;
		grid-template-rows: minmax(0, 1fr);
		block-size: 100%;
		background: var(--bg);
		color: var(--text);
		font-family: var(--font-ui);
		user-select: none;
	}

	.web-main {
		display: grid;
		align-content: start;
		gap: 10px;
		padding: 14px 12px 54px;
		overflow: hidden;
	}

	/* Phone: floating bottom pill tab bar (matches MyBicocca Web NavTabBar & ThemePreview) */
	.web-nav {
		position: absolute;
		inset-inline: 10px;
		inset-block-end: 10px;
		z-index: 2;
		padding: 4px;
		border-radius: var(--r-pill);
		background: var(--surface-raised);
		box-shadow: var(--elev-2);
	}

	.brand-row,
	.nav-label,
	.nav-user,
	.desktop-only {
		display: none;
	}

	.nav-list {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 2px;
	}

	.nav-link {
		display: grid;
		place-items: center;
		block-size: 28px;
		border-radius: var(--r-pill);
		color: var(--text-muted);
		transition:
			background-color 260ms var(--ease-out),
			color 260ms var(--ease-out);
	}

	.nav-link :global(svg) {
		inline-size: 14px;
		block-size: 14px;
	}

	.nav-link.active {
		background: var(--container);
		color: var(--accent-text);
	}

	/* Typography & Carta atoms inside preview */
	.page-head {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: 8px;
	}

	.eyebrow {
		margin: 0;
		color: var(--text-subtle);
		font: 600 0.52rem / 1.2 var(--font-ui);
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.serif-title {
		margin: 1px 0 0;
		font: 500 1.02rem / 1.12 var(--font-display);
		letter-spacing: -0.015em;
	}

	.mini-seg {
		display: inline-flex;
		gap: 2px;
		padding: 2px;
		border-radius: var(--r-pill);
		background: var(--surface-sunken);
		box-shadow: inset 0 0 0 1px var(--hairline);
		flex-shrink: 0;
	}

	.mini-seg-item {
		padding: 3px 7px;
		border-radius: var(--r-pill);
		color: var(--text-muted);
		font: 600 0.54rem / 1 var(--font-ui);
	}

	.mini-seg-item.active {
		background: var(--container);
		color: var(--on-container);
	}

	.status-pill {
		padding: 3px 8px;
		border-radius: var(--r-pill);
		background: var(--container);
		color: var(--on-container);
		font: 600 0.55rem / 1 var(--font-ui);
		white-space: nowrap;
	}

	.status-pill.ok {
		background: var(--success-container);
		color: var(--on-success-container);
	}

	.day-strip {
		display: grid;
		grid-template-columns: repeat(7, 1fr);
		gap: 3px;
		text-align: center;
	}

	.day-pill {
		display: grid;
		justify-items: center;
		gap: 1px;
		padding: 4px 0;
		border-radius: var(--r-sm);
		color: var(--text-muted);
		font-size: 0.56rem;
		line-height: 1.1;
		transition:
			background-color 240ms var(--ease-out),
			color 240ms var(--ease-out);
	}

	.day-pill small {
		font-size: 0.48rem;
		opacity: 0.75;
	}

	.day-pill.active {
		background: var(--accent);
		color: var(--on-accent);
	}

	.cal-grid,
	.two-col,
	.stack {
		display: grid;
		gap: 8px;
		min-inline-size: 0;
	}

	.timeline {
		display: grid;
		gap: 6px;
	}

	.now-line {
		block-size: 2px;
		border-radius: var(--r-pill);
		background: var(--accent);
	}

	.slot-card {
		display: grid;
		gap: 1px;
		padding: 7px 9px;
		border-radius: var(--r-sm);
		background: var(--course-container);
		box-shadow: inset 3px 0 0 var(--course-bar);
		transition:
			opacity 280ms var(--ease-out),
			background-color 280ms var(--ease-out);
	}

	.slot-card.skeleton {
		background: var(--surface-sunken);
		box-shadow: none;
		opacity: 0.55;
	}

	.slot-time {
		color: var(--text-muted);
		font-size: 0.52rem;
		font-variant-numeric: tabular-nums;
	}

	.slot-title {
		font-size: 0.66rem;
		font-weight: 600;
	}

	.slot-meta {
		color: var(--text-muted);
		font-size: 0.54rem;
	}

	/* Carta Cards & ListGroup */
	.carta-card {
		display: grid;
		gap: 6px;
		padding: 10px;
		border-radius: var(--r-md);
		background: var(--surface);
		box-shadow: var(--elev-1);
	}

	.carta-card.compact {
		gap: 4px;
		padding: 8px 10px;
	}

	.card-label {
		color: var(--text-muted);
		font-size: 0.54rem;
		font-weight: 500;
	}

	.card-strong {
		font-size: 0.68rem;
		font-weight: 600;
	}

	.card-foot {
		color: var(--text-subtle);
		font-size: 0.52rem;
	}

	.serif-num {
		color: var(--accent-text);
		font: 500 1.25rem / 1 var(--font-display);
		letter-spacing: -0.025em;
		font-variant-numeric: tabular-nums;
	}

	.serif-num.sm {
		font-size: 1.05rem;
	}

	.serif-num.sm small {
		color: var(--text-muted);
		font-size: 0.62rem;
		font-family: var(--font-ui);
	}

	.serif-num.ok {
		color: var(--success);
	}

	.meter {
		block-size: 4px;
		border-radius: var(--r-pill);
		background: var(--track);
		overflow: hidden;
	}

	.meter span {
		display: block;
		block-size: 100%;
		border-radius: var(--r-pill);
		background: var(--accent);
	}

	.kpi-pair {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 6px;
	}

	.student-badge {
		display: grid;
		gap: 10px;
		padding: 10px 12px;
		border-radius: var(--r-md);
		background: linear-gradient(135deg, var(--brand) 0%, var(--brand-deep) 100%);
		color: #fff;
		box-shadow: var(--elev-2);
	}

	.sb-top {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		font-size: 0.5rem;
		opacity: 0.9;
	}

	.sb-top strong {
		font-size: 0.64rem;
	}

	.sb-bottom {
		display: grid;
		gap: 1px;
		font-size: 0.62rem;
		letter-spacing: 0.03em;
	}

	.sb-bottom span {
		font-size: 0.52rem;
		opacity: 0.82;
	}

	.trend-svg {
		inline-size: 100%;
		block-size: 56px;
	}

	.course-grid {
		display: grid;
		gap: 6px;
	}

	.course-card {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 10px;
		border-radius: var(--r-md);
		background: var(--surface);
		box-shadow: var(--elev-1);
	}

	.course-swatch {
		flex-shrink: 0;
		inline-size: 18px;
		block-size: 18px;
		border-radius: 5px;
		background: var(--course-container);
		box-shadow: inset 3px 0 0 var(--course-bar);
	}

	.course-info {
		flex: 1;
		display: grid;
		gap: 1px;
		min-inline-size: 0;
	}

	.course-info strong {
		font-size: 0.64rem;
		font-weight: 600;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.course-info small {
		color: var(--text-muted);
		font-size: 0.52rem;
	}

	.star {
		color: var(--gold);
		display: grid;
	}

	.star :global(svg) {
		inline-size: 12px;
		block-size: 12px;
	}

	.list-group {
		display: grid;
		border-radius: var(--r-md);
		background: var(--surface);
		box-shadow: var(--elev-1);
		overflow: hidden;
	}

	.list-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 8px 10px;
		font-size: 0.62rem;
	}

	.list-row + .list-row {
		box-shadow: inset 0 1px 0 var(--hairline);
	}

	.grade-chip {
		padding: 2px 6px;
		border-radius: var(--r-xs);
		background: var(--container);
		color: var(--on-container);
		font-size: 0.58rem;
		font-variant-numeric: tabular-nums;
	}

	.grade-chip.gold {
		background: var(--gold-container);
		color: var(--on-gold-container);
	}

	.accent-val {
		color: var(--accent-text);
		font-size: 0.58rem;
		font-weight: 600;
	}

	.crowd-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
	}

	.crowd-bars {
		display: grid;
		grid-template-columns: repeat(8, 1fr);
		align-items: end;
		gap: 4px;
		block-size: 52px;
	}

	.cbar {
		border-radius: 3px 3px 1px 1px;
		background: var(--track);
	}

	.cbar.now {
		background: var(--accent);
	}

	.fake-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		block-size: 28px;
		padding-inline: 12px;
		border-radius: var(--r-sm);
		background: var(--accent);
		color: var(--on-accent);
		font: 600 0.6rem / 1 var(--font-ui);
	}

	.dish-col {
		display: grid;
		gap: 1px;
		min-inline-size: 0;
	}

	.dish-col strong {
		font-size: 0.62rem;
		font-weight: 600;
	}

	.dish-col small {
		color: var(--text-muted);
		font-size: 0.5rem;
	}

	.heart {
		color: var(--border-strong);
		display: grid;
		transition: color 240ms var(--ease-out);
	}

	.heart.liked {
		color: var(--accent);
	}

	.heart :global(svg) {
		inline-size: 13px;
		block-size: 13px;
	}

	/* Protection preview: matches LockedPreview.svelte */
	.locked-wrap {
		display: grid;
		block-size: 100%;
	}

	.locked-wrap > * {
		grid-area: 1 / 1;
	}

	.locked-bg {
		filter: blur(5px) saturate(0.72);
		transform: scale(1.05);
	}

	.locked-veil {
		position: relative;
		display: grid;
		place-content: center;
		justify-items: center;
		gap: 12px;
		background: color-mix(in oklch, var(--bg) 58%, transparent);
	}

	.lock-badge {
		display: grid;
		place-items: center;
		inline-size: 46px;
		block-size: 46px;
		border-radius: var(--r-md);
		background: var(--accent);
		color: var(--on-accent);
		box-shadow: var(--elev-2);
	}

	.lock-badge :global(svg) {
		inline-size: 22px;
		block-size: 22px;
	}

	.pin-dots {
		display: flex;
		gap: 9px;
	}

	.dot {
		inline-size: 9px;
		block-size: 9px;
		border-radius: 50%;
		border: 1.5px solid var(--border-strong);
		transition:
			background-color 220ms var(--ease-out),
			border-color 220ms var(--ease-out);
	}

	.dot.filled {
		border-color: var(--accent);
		background: var(--accent);
	}

	/* Desktop / Tablet Window layout inside wide preview containers (>= 440px) */
	@container preview (width >= 440px) {
		.web-shell {
			grid-template-columns: 26% minmax(0, 1fr);
		}

		.web-nav {
			position: static;
			display: grid;
			grid-template-rows: auto 1fr auto;
			gap: 12px;
			padding: 14px 10px 12px;
			border-radius: 0;
			background: var(--bg);
			box-shadow: inset -1px 0 0 var(--hairline);
		}

		.brand-row {
			display: flex;
			align-items: center;
			padding-inline: 6px;
		}

		.nav-list {
			grid-template-columns: 1fr;
			align-content: start;
			gap: 2px;
		}

		.nav-link {
			display: flex;
			align-items: center;
			gap: 7px;
			block-size: 26px;
			padding-inline: 8px;
			border-radius: var(--r-sm);
			font: 500 0.62rem / 1 var(--font-ui);
		}

		.nav-link.active {
			font-weight: 600;
		}

		.nav-label {
			display: block;
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}

		.nav-user {
			display: flex;
			align-items: center;
			gap: 6px;
			padding: 6px;
			border-radius: var(--r-sm);
			background: var(--surface);
			box-shadow: var(--elev-1);
		}

		.user-dot {
			display: grid;
			place-items: center;
			inline-size: 20px;
			block-size: 20px;
			border-radius: 50%;
			background: var(--accent);
			color: var(--on-accent);
			font: 600 0.5rem / 1 var(--font-ui);
			flex-shrink: 0;
		}

		.user-meta {
			display: grid;
			min-inline-size: 0;
		}

		.user-meta b {
			font-size: 0.56rem;
			white-space: nowrap;
			overflow: hidden;
			text-overflow: ellipsis;
		}

		.user-meta small {
			color: var(--text-subtle);
			font-size: 0.48rem;
		}

		.web-main {
			padding: 16px 18px;
			gap: 12px;
		}

		.serif-title {
			font-size: 1.2rem;
		}

		.desktop-only {
			display: grid;
		}

		.cal-grid {
			grid-template-columns: minmax(0, 1.35fr) minmax(0, 0.85fr);
			align-items: start;
			gap: 10px;
		}

		.two-col {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			align-items: start;
			gap: 10px;
		}

		.course-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 8px;
		}
	}
</style>
