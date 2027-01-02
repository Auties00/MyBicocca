<script lang="ts">
	import IconEnvelopeSimple from '~icons/ph/envelope-simple';
	import { m } from '#lib/paraglide/messages.js';
	import Avatar from '#lib/ui/Avatar.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import type { StaffMember } from '../../course.svelte.ts';

	interface Props {
		staff: readonly StaffMember[];
		courseTitle: string | undefined;
	}

	let { staff, courseTitle }: Props = $props();

	const roles: Record<StaffMember['role'], () => string> = {
		teacher: m.course_role_teacher,
		tutor: m.course_role_tutor,
		assistant: m.course_role_assistant,
		staff: m.course_role_staff
	};

	/** A mail about this course: its subject names it, as the Android app writes it. */
	function mailto(email: string): `mailto:${string}` {
		const subject = encodeURIComponent(`${courseTitle ?? ''} | `);
		return `mailto:${email}?subject=${subject}`;
	}
</script>

<!-- Rows as ListRow's; not one of them, for it opens what lies outside the app in a tab of its own,
     and a mail would leave that tab empty. -->
<ListGroup title={m.course_staff()} size="sm" columns>
	{#each staff as member, index (`${member.name}-${index}`)}
		<li>
			<svelte:element
				this={member.email ? 'a' : 'div'}
				class={['member', { link: member.email }]}
				href={member.email ? mailto(member.email) : undefined}
			>
				<Avatar name={member.name} size={36} tone="neutral" />
				<span class="who">
					<span class="name">{member.name}</span>
					<span class="role">{roles[member.role]()}</span>
				</span>
				{#if member.email}
					<span class="sr-only">, {m.course_staff_write()}</span>
					<IconEnvelopeSimple class="mail" aria-hidden="true" />
				{/if}
			</svelte:element>
		</li>
	{/each}
</ListGroup>

<style>
	.member {
		display: grid;
		grid-template-columns: 36px minmax(0, 1fr) auto;
		align-items: center;
		gap: 12px;
		block-size: 100%;
		min-block-size: 60px;
		padding: 10px 16px;
		border-radius: inherit;
		background: var(--surface);
		box-shadow: var(--inner-light);
		color: inherit;
		text-decoration: none;
		transition: background-color var(--dur-fast) var(--ease-out);
	}

	@media (hover: hover) {
		.link:hover {
			background: var(--surface-hover);
			transition-duration: 0s;
		}
	}

	.link:active {
		background: var(--surface-hover);
	}

	.link:focus-visible {
		outline-offset: -2px;
	}

	.who {
		display: grid;
		gap: 2px;
		min-inline-size: 0;
	}

	.name {
		font: var(--type-row-title);
		letter-spacing: var(--track-row-title);
		overflow-wrap: anywhere;
	}

	.role {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	/* On the axis of the arrows of the rows under it. */
	.member :global(.mail) {
		inline-size: 18px;
		max-inline-size: none;
		block-size: 18px;
		margin-inline-end: -4px;
		color: var(--icon-subtle);
	}
</style>
