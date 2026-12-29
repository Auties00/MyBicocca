import { serviceCatalog, type ServiceEntry, type ServiceGroup } from '#lib/shell/catalog.ts';

export const serviceGroups: readonly ServiceGroup[] = ['teaching', 'bookings', 'documents', 'fees'];

export function servicesOf(group: ServiceGroup): ServiceEntry[] {
	return serviceCatalog.filter((entry) => entry.group === group);
}

export function serviceEntry(id: string): ServiceEntry {
	const entry = serviceCatalog.find((item) => item.id === id);
	if (entry === undefined) throw new Error(`The service catalog lists no ${id} page`);
	return entry;
}
