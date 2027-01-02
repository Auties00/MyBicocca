<script lang="ts">
	import IconAccess from '~icons/ph/identification-badge';
	import IconAcquisition from '~icons/ph/stack-plus';
	import IconArmchair from '~icons/ph/armchair';
	import IconExchange from '~icons/ph/arrows-left-right';
	import IconGlobe from '~icons/ph/globe-simple';
	import IconLoans from '~icons/ph/book-open';
	import IconOpenAccess from '~icons/ph/lock-simple-open';
	import IconPeople from '~icons/ph/users-three';
	import IconPrinter from '~icons/ph/printer';
	import IconTraining from '~icons/ph/chalkboard-teacher';
	import { m } from '#lib/paraglide/messages.js';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import type { ExternalHref } from '#lib/ui/types.ts';
	import { homeHref } from '../links.ts';

	const SITE = 'https://www.biblio.unimib.it/it/servizi';
	const page = (slug: string) => `${SITE}/${slug}` as ExternalHref;

	const services = [
		{ slug: 'accesso-e-consultazione', title: m.library_service_access, icon: IconAccess },
		{ slug: 'spazi-studio', title: m.library_service_study_spaces, icon: IconArmchair },
		{ slug: 'prestito-libri-e-ebook', title: m.library_service_loans, icon: IconLoans },
		{ slug: 'fotocopiatura-e-stampa', title: m.library_service_print, icon: IconPrinter },
		{ slug: 'formazione-degli-utenti', title: m.library_service_training, icon: IconTraining },
		{
			slug: 'servizi-interbibliotecari',
			title: m.library_service_interlibrary,
			icon: IconExchange
		},
		{
			slug: 'acquisizione-risorse-bibliografiche',
			title: m.library_service_acquisition,
			icon: IconAcquisition
		},
		{ slug: 'utenti-esterni-e-alumni', title: m.library_service_external, icon: IconPeople },
		{
			slug: 'open-access-sconti-autori-it',
			title: m.library_service_open_access,
			icon: IconOpenAccess
		}
	];
</script>

<svelte:head>
	<title>{m.library_services()} · {m.library_title()} · {m.app_name()}</title>
</svelte:head>

<Page width="reading">
	<PageHeader title={m.library_services()} back={{ href: homeHref(), label: m.library_title() }} />

	<ListGroup label={m.library_services()}>
		{#each services as { slug, title, icon } (slug)}
			<ListRow title={title()} {icon} href={page(slug)} />
		{/each}
	</ListGroup>
	<ListGroup label={m.library_service_all()}>
		<ListRow title={m.library_service_all()} icon={IconGlobe} href={SITE} />
	</ListGroup>
</Page>
