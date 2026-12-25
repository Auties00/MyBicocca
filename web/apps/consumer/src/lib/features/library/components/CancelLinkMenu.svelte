<script lang="ts">
	import IconCalendarSlash from '~icons/ph/calendar-slash';
	import IconDotsThree from '~icons/ph/dots-three-outline-vertical';
	import { m } from '#lib/paraglide/messages.js';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Menu from '#lib/ui/Menu.svelte';
	import { cancelHref } from '../links.ts';
</script>

<!-- A booking made by email is cancelled with its link, which needs no account. -->
<Menu
	label={m.library_account_menu()}
	placement="bottom-end"
	items={[{ label: m.library_cancel_link_title(), icon: IconCalendarSlash, href: cancelHref() }]}
>
	{#snippet trigger(props)}
		<IconButton {...props} icon={IconDotsThree} label={m.library_account_menu()} variant="ghost" />
	{/snippet}
</Menu>
