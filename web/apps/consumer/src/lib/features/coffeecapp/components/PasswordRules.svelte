<!-- CoffeecApp's rules for a new password, each ticked off as the password meets it. -->
<script lang="ts">
	import IconCheck from '~icons/ph/check-circle-fill';
	import IconCircle from '~icons/ph/circle';
	import { m } from '#lib/paraglide/messages.js';
	import {
		PASSWORD_RULES,
		PASSWORD_SPECIALS,
		brokenPasswordRules,
		type PasswordRule
	} from '../model.ts';

	interface Props {
		password: string;
		id?: string;
	}

	let { password, id }: Props = $props();

	const broken = $derived(new Set(brokenPasswordRules(password)));

	function label(rule: PasswordRule): string {
		switch (rule) {
			case 'length':
				return m.coffeecapp_password_rule_length();
			case 'upper':
				return m.coffeecapp_password_rule_upper();
			case 'lower':
				return m.coffeecapp_password_rule_lower();
			case 'digit':
				return m.coffeecapp_password_rule_digit();
			case 'special':
				return m.coffeecapp_password_rule_special({
					specials: PASSWORD_SPECIALS.split('').join(' ')
				});
		}
	}
</script>

<ul class="rules" {id} aria-label={m.coffeecapp_password_rules()}>
	{#each PASSWORD_RULES as rule (rule)}
		{@const met = password.length > 0 && !broken.has(rule)}
		<li class={{ met }}>
			{#if met}<IconCheck aria-hidden="true" />{:else}<IconCircle aria-hidden="true" />{/if}
			<span>{label(rule)}</span>
			<span class="sr-only">{met ? m.coffeecapp_password_rule_met() : ''}</span>
		</li>
	{/each}
</ul>

<style>
	.rules {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
		gap: var(--sp-1) var(--sp-3);
		margin: 0;
		padding: 0;
		list-style: none;
		font: var(--type-meta);
		color: var(--text-muted);
	}

	li {
		display: flex;
		align-items: center;
		gap: var(--sp-2);
		transition: color var(--dur-fast) var(--ease-out);
	}

	li :global(svg) {
		flex: none;
		inline-size: 14px;
		block-size: 14px;
	}

	li.met {
		color: var(--success);
	}
</style>
