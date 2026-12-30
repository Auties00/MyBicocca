<script lang="ts">
	import IconArrowClockwise from '~icons/ph/arrow-clockwise';
	import IconNfc from '~icons/ph/contactless-payment';
	import IconCreditCard from '~icons/ph/credit-card';
	import IconSignOut from '~icons/ph/sign-out';
	import {
		TOP_UP_AMOUNTS,
		formatMilliEuros,
		formatTagUid,
		formatWholeEuros
	} from '#lib/features/coffeecapp/model.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { shellHref } from '#lib/shell/nav.ts';
	import Button from '#lib/ui/Button.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import SegmentedControl from '#lib/ui/SegmentedControl.svelte';
	import PreviewAppShell, { type PreviewShellClass } from './PreviewAppShell.svelte';
	import { PREVIEW_STUDENT } from './previewData.ts';

	interface Props {
		sizeClass: PreviewShellClass;
	}

	let { sizeClass }: Props = $props();

	const locale = $derived(getLocale());
	const amounts = $derived(
		TOP_UP_AMOUNTS.map((value) => ({
			value: String(value),
			label: formatWholeEuros(value, locale)
		}))
	);
	const card = 'Visa •••• 4242';
</script>

<!-- The CoffeecApp page signed in, as CoffeecAppPage.svelte lays it out. -->
<PreviewAppShell {sizeClass} active="services" mobileTitle={m.coffeecapp_title()} mobileBack>
	<Page width="dashboard">
		<PageHeader
			title={m.coffeecapp_title()}
			subtitle={m.coffeecapp_subtitle()}
			back={{ href: shellHref('services'), label: m.shell_services() }}
		/>

		<div class="layout">
			<div class="column">
				<section class="panel wallet-hero">
					<div class="panel-heading">
						<p class="eyebrow">{m.coffeecapp_balance()}</p>
						<IconButton
							icon={IconArrowClockwise}
							label={m.coffeecapp_refresh()}
							onclick={() => {}}
						/>
					</div>
					<p class="balance">{formatMilliEuros(12_400, locale)}</p>
				</section>

				<section class="panel">
					<div class="panel-heading">
						<div>
							<h2>{m.coffeecapp_top_up()}</h2>
							{#if sizeClass !== 'compact'}<p>{m.coffeecapp_top_up_body()}</p>{/if}
						</div>
					</div>
					<SegmentedControl label={m.coffeecapp_amount()} full options={amounts} value="10" />
					<Button variant="solid" icon={IconCreditCard} full onclick={() => {}}>
						{m.coffeecapp_pay_with_card({ card })}
					</Button>
				</section>

				<section class="panel">
					<h2>{m.coffeecapp_tag()}</h2>
					<div class="row">
						<span class="glyph" aria-hidden="true"><IconNfc /></span>
						<div>
							<p class="row-title">{m.coffeecapp_tag_linked()}</p>
							<p class="code">{formatTagUid('04A1B2C3D4E5F6')}</p>
						</div>
					</div>
				</section>
			</div>

			{#if sizeClass === 'expanded'}
				<aside class="column">
					<section class="panel">
						<div class="panel-heading">
							<p class="eyebrow">{m.coffeecapp_account()}</p>
							<IconButton icon={IconSignOut} label={m.coffeecapp_sign_out()} onclick={() => {}} />
						</div>
						<h2>{PREVIEW_STUDENT.name}</h2>
						<dl class="facts">
							<div>
								<dt>{m.coffeecapp_phone()}</dt>
								<dd>+39 333 123 4567</dd>
							</div>
						</dl>
					</section>
					<section class="panel">
						<h2>{m.coffeecapp_cards()}</h2>
						<div class="row">
							<span class="glyph" aria-hidden="true"><IconCreditCard /></span>
							<p class="row-title">{card}</p>
						</div>
					</section>
				</aside>
			{/if}
		</div>
	</Page>
</PreviewAppShell>

<style>
	/* CoffeecAppPage.svelte's layout and panels */
	.layout {
		display: grid;
		gap: var(--sp-4);
		align-items: start;
	}

	@container page (width >= 960px) {
		.layout {
			grid-template-columns: minmax(0, 1fr) minmax(280px, 360px);
		}
	}

	.column {
		display: grid;
		gap: var(--sp-4);
		min-inline-size: 0;
	}

	.panel {
		display: grid;
		gap: var(--sp-3);
		min-inline-size: 0;
		padding: var(--sp-5);
		border: 1px solid var(--hairline);
		border-radius: var(--r-lg);
		background: var(--surface-raised);
	}

	.panel h2,
	.panel p {
		margin: 0;
	}

	.panel h2 {
		font: var(--type-title-s);
	}

	.panel p {
		color: var(--text-muted);
	}

	.panel-heading {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-3);
	}

	.panel-heading > div {
		display: grid;
		gap: var(--sp-1);
	}

	.panel-heading > :global(button) {
		margin-block: calc(var(--control-h) / -2);
	}

	.eyebrow {
		font: var(--type-label-s, inherit);
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}

	.wallet-hero {
		background:
			radial-gradient(120% 140% at 100% 0%, var(--accent-container) 0%, transparent 60%),
			var(--surface-raised);
	}

	.balance {
		font: var(--type-display-m, var(--type-title-l));
		font-variant-numeric: tabular-nums;
		color: var(--text) !important;
	}

	.row {
		display: flex;
		align-items: center;
		gap: var(--sp-3);
	}

	.glyph {
		display: inline-grid;
		place-items: center;
		inline-size: 40px;
		block-size: 40px;
		border-radius: var(--r-md);
		background: var(--accent-container);
		color: var(--accent-text);
		font-size: 1.25rem;
	}

	.row-title {
		color: var(--text) !important;
		font-weight: 600;
	}

	.code {
		font-family: var(--font-mono, monospace);
		letter-spacing: 0.04em;
	}

	.facts {
		display: grid;
		gap: var(--sp-3);
		margin: 0;
	}

	.facts dt {
		color: var(--text-muted);
		font: var(--type-label-s, inherit);
	}

	.facts dd {
		margin: 0;
	}
</style>
