<script lang="ts">
	import { courseSlot } from '#lib/ui/courseSlot.ts';

	interface Props {
		/** The author's full name; the same name always gets the same colour. */
		name: string;
		size?: number;
	}

	let { name, size = 40 }: Props = $props();

	/* Moodle pictures are almost always the placeholder: tinted initials tell people apart. */
	const slot = $derived(courseSlot(name));
	const initials = $derived(
		name
			.trim()
			.split(/\s+/)
			.filter(Boolean)
			.filter((_, index, all) => index === 0 || index === all.length - 1)
			.map((part) => part[0]?.toLocaleUpperCase())
			.join('')
	);
</script>

<span class="avatar" data-course={slot} style:--size="{size}px" aria-hidden="true">
	{initials}
</span>

<style>
	.avatar {
		display: inline-grid;
		place-items: center;
		flex-shrink: 0;
		inline-size: var(--size);
		block-size: var(--size);
		border-radius: 50%;
		background: light-dark(oklch(90% 0.05 var(--course-h)), oklch(34% 0.06 var(--course-h)));
		color: light-dark(oklch(36% 0.1 var(--course-h)), oklch(92% 0.04 var(--course-h)));
		font: 600 max(11px, var(--size) * 0.38) / 1 var(--font-ui);
		letter-spacing: 0.01em;
		user-select: none;
	}
</style>
