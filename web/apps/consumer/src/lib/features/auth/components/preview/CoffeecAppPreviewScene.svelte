<script lang="ts">
	import IconNfc from '~icons/ph/contactless-payment';
	import IconCreditCard from '~icons/ph/credit-card';
	import IconPlus from '~icons/ph/plus';
	import IconUser from '~icons/ph/user-circle';
	import Panel from '#lib/features/coffeecapp/components/Panel.svelte';
	import WalletPanel from '#lib/features/coffeecapp/components/WalletPanel.svelte';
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
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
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
	const amounts = $derived([
		...TOP_UP_AMOUNTS.map((value) => ({
			value: String(value),
			label: formatWholeEuros(value, locale)
		})),
		{ value: 'other', label: m.coffeecapp_amount_other() }
	]);
	const nothing = () => {};
</script>

<!-- The CoffeecApp page signed in, as CoffeecAppPage.svelte lays it out, with its own panels. -->
<PreviewAppShell {sizeClass} active="services" mobileTitle={m.coffeecapp_title()} mobileBack>
	<Page width="dashboard">
		<PageHeader
			title={m.coffeecapp_title()}
			back={{ href: shellHref('services'), label: m.shell_services() }}
		/>

		<div class={['layout', { two: sizeClass === 'expanded' }]}>
			<div class="column">
				<WalletPanel
					wallet={{ totalBalance: 12_400, subWallets: [] }}
					ended={false}
					updatedAt={undefined}
					{locale}
					ondispenser={nothing}
					ontopup={nothing}
				/>
				<Panel id="preview-top-up" title={m.coffeecapp_top_up()}>
					<SegmentedControl label={m.coffeecapp_amount()} full options={amounts} value="10" />
					<Button variant="solid" icon={IconCreditCard} full onclick={nothing}>
						{m.coffeecapp_pay_amount_with_card({
							amount: formatMilliEuros(10_000, locale),
							card: '•••• 4242'
						})}
					</Button>
				</Panel>
				{#if sizeClass === 'expanded'}
					<Panel id="preview-tag" title={m.coffeecapp_tag()}>
						<div class="line">
							<span class="glyph"><IconNfc /></span>
							<div>
								<p class="title">{m.coffeecapp_tag_linked()}</p>
								<p class="code">{formatTagUid('04A1B2C3D4E5F6')}</p>
							</div>
						</div>
					</Panel>
				{:else}
					<ListGroup label={m.coffeecapp_title()}>
						<ListRow
							icon={IconNfc}
							title={m.coffeecapp_tag()}
							meta={m.coffeecapp_row_linked()}
							chevron
							onclick={nothing}
						/>
						<ListRow
							icon={IconCreditCard}
							title={m.coffeecapp_cards()}
							meta="1"
							metaEnd
							chevron
							onclick={nothing}
						/>
						<ListRow
							icon={IconUser}
							title={m.coffeecapp_account()}
							description="+39 333 123 4567"
							chevron
							onclick={nothing}
						/>
					</ListGroup>
				{/if}
			</div>

			{#if sizeClass === 'expanded'}
				<div class="column">
					<Panel id="preview-cards" title={m.coffeecapp_cards()}>
						{#snippet actions()}
							<IconButton icon={IconPlus} label={m.coffeecapp_add_card()} onclick={nothing} />
						{/snippet}
						<div class="line">
							<span class="glyph"><IconCreditCard /></span>
							<p class="title">Visa •••• 4242</p>
						</div>
					</Panel>
					<Panel id="preview-account" title={m.coffeecapp_account()}>
						<p class="title">{PREVIEW_STUDENT.name}</p>
						<div>
							<p>{m.coffeecapp_phone()}</p>
							<p class="value">+39 333 123 4567</p>
						</div>
					</Panel>
				</div>
			{/if}
		</div>
	</Page>
</PreviewAppShell>

<style>
	/* CoffeecAppPage.svelte's layout, and the lines of its panels. */
	.layout {
		display: grid;
		gap: var(--sp-4);
		align-items: start;
	}

	.two {
		grid-template-columns: minmax(0, 1fr) minmax(300px, 32%);
	}

	.column {
		display: grid;
		gap: var(--sp-4);
		min-inline-size: 0;
	}

	p {
		margin: 0;
		color: var(--text-muted);
	}

	.line {
		display: flex;
		align-items: center;
		gap: var(--sp-3);
	}

	.glyph {
		display: inline-grid;
		flex: none;
		place-items: center;
		inline-size: 40px;
		block-size: 40px;
		border-radius: var(--r-md);
		background: var(--container);
		color: var(--on-container);
		font-size: 1.25rem;
	}

	.title {
		color: var(--text);
		font-weight: 600;
	}

	.value {
		color: var(--text);
	}

	.code {
		font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
		letter-spacing: 0.04em;
	}
</style>
