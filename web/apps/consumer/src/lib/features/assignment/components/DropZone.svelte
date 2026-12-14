<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import FileDrop from '#lib/ui/FileDrop.svelte';

	interface Props {
		/** The picker's `accept`. */
		accept: string | undefined;
		multiple: boolean;
		disabled: boolean;
		/** What the zone takes: count, size, types. */
		hint: string;
		/** Id of the element naming the zone. */
		labelledby: string;
		/** A slim row with just the button, for when the list is full and picks replace. */
		compact?: boolean;
		/** The button's label; "Choose files" by default. */
		action?: string;
		onfiles: (files: File[]) => void;
	}

	let { action, ...rest }: Props = $props();
</script>

<!-- The submission's files: the app's drop zone, in the words of an assignment. -->
<FileDrop
	{...rest}
	lead={m.assignment_editor_drop()}
	release={m.assignment_editor_drop_release()}
	or={m.assignment_editor_or()}
	action={action ?? m.assignment_editor_choose()}
/>
