import type { Kind } from '@mybicocca/lab-server/protocol';
import type { FieldSpec } from '#lib/ui/field.ts';
import { AREA_USES, LINE_LAYERS, STATUSES } from './editor.svelte.ts';
import type { Venue } from './venue.svelte.ts';

export interface FieldPlace extends FieldSpec {
	name: string;
	width?: 'half' | 'third';
}

export interface FieldGroup {
	title?: string;
	fields: FieldPlace[];
}

const used = (values: Iterable<string | null | undefined>) =>
	[...new Set(values)].filter((v): v is string => !!v).sort();

/** What can be edited on an item, in the order shown. */
export function groupsOf(kind: Kind, venue: Venue): FieldGroup[] {
	const floors = [...venue.items.floor.values()]
		.sort((a, b) => a.fields.level - b.fields.level)
		.map((f) => [f.id, f.id] as const);
	const floor: FieldPlace = {
		name: 'floor',
		label: 'Floor',
		type: 'choice',
		options: floors,
		required: true,
		width: 'third'
	};
	const metres = (name: string, label: string, required = true): FieldPlace => ({
		name,
		label,
		type: 'number',
		digits: 2,
		unit: 'm',
		required,
		width: 'third'
	});
	switch (kind) {
		case 'beacon': {
			const walls = [...venue.items.beacon.values()].map((b) => b.fields.wall);
			return [
				{
					fields: [
						{ name: 'label', label: 'Label', type: 'text', required: true, width: 'half' },
						{
							name: 'status',
							label: 'Status',
							type: 'choice',
							options: Object.entries(STATUSES),
							required: true,
							width: 'half'
						},
						{ ...floor, required: false },
						metres('x', 'X', false),
						metres('y', 'Y', false),
						metres('z', 'Height', false),
						{ name: 'wall', label: 'Wall', type: 'text', suggestions: used(walls), width: 'third' },
						{ name: 'building', label: 'Building', type: 'text', width: 'third' },
						{ name: 'place', label: 'Where exactly', type: 'long' }
					]
				},
				{
					title: 'Radio',
					fields: [
						{ name: 'broadcastId', label: 'Broadcast ID', type: 'text' },
						{ name: 'otherIds', label: 'Other IDs it broadcasts, one per line', type: 'list' },
						{ name: 'code', label: 'Code on the case', type: 'text', width: 'half' },
						{ name: 'mac', label: 'MAC address', type: 'text', width: 'half' },
						{ name: 'txPower', label: 'Power', type: 'number', unit: 'dBm', width: 'half' },
						{ name: 'intervalMs', label: 'Interval', type: 'number', unit: 'ms', width: 'half' }
					]
				}
			];
		}
		case 'checkpoint':
			return [
				{
					fields: [
						{ name: 'name', label: 'Name', type: 'text', required: true },
						floor,
						metres('x', 'X'),
						metres('y', 'Y'),
						{ name: 'description', label: 'Where exactly', type: 'long' },
						{ name: 'measured', label: 'Measured on site', type: 'check' },
						{ name: 'temporary', label: 'Temporary', type: 'check' }
					]
				}
			];
		case 'room': {
			const uses = [...venue.items.room.values()].map((r) => r.fields.use);
			return [
				{
					fields: [
						{ name: 'number', label: 'Number', type: 'text', width: 'half' },
						{
							name: 'use',
							label: 'Type',
							type: 'text',
							suggestions: used([...uses, 'corridor', 'stairs', 'lift']),
							width: 'half'
						},
						{ name: 'name', label: 'Name', type: 'text' },
						floor,
						metres('x', 'X'),
						metres('y', 'Y')
					]
				}
			];
		}
		case 'route':
			return [{ fields: [{ name: 'name', label: 'Name', type: 'text', required: true }] }];
		case 'line':
			return [
				{
					fields: [
						{
							name: 'layer',
							label: 'What it is',
							type: 'choice',
							options: Object.entries(LINE_LAYERS),
							required: true
						}
					]
				}
			];
		case 'area':
			return [
				{
					fields: [
						{
							name: 'use',
							label: 'Walkable as',
							type: 'choice',
							options: Object.entries(AREA_USES),
							required: true
						}
					]
				}
			];
		case 'phone':
			return [
				{
					fields: [
						{ name: 'name', label: 'Name', type: 'text', required: true },
						{ name: 'model', label: 'Model', type: 'text', width: 'half' },
						{ name: 'osVersion', label: 'Android', type: 'text', width: 'half' },
						{ name: 'notes', label: 'Notes', type: 'long' }
					]
				}
			];
		default:
			return [];
	}
}

const EXTRA: Record<string, string> = {
	points: 'Shape',
	order: 'Order',
	checkpoints: 'Checkpoints',
	photo: 'Photo',
	slots: 'Slots',
	frames: 'Frames',
	bounds: 'Size',
	level: 'Level',
	batteryResetAtMs: 'Battery changed',
	createdAtMs: 'Added',
	hasBaro: 'Barometer',
	hasGyro: 'Gyroscope',
	rtt: 'Wi-Fi ranging'
};

/** What a field is called where only its key is known, as in the history. */
export function fieldName(kind: Kind, name: string, venue: Venue): string {
	const known = groupsOf(kind, venue)
		.flatMap((g) => g.fields)
		.find((f) => f.name === name);
	return known?.label ?? EXTRA[name] ?? name;
}

/** A stored value as text. */
export function valueText(name: string, value: unknown, venue: Venue): string {
	if (value === null || value === undefined || value === '') return 'nothing';
	if (typeof value === 'boolean') return value ? 'yes' : 'no';
	if (name === 'points') return `${(value as number[]).length / 2} points`;
	if (name === 'checkpoints') {
		const names = (value as string[]).map((id) => venue.get('checkpoint', id)?.fields.name ?? '?');
		return names.join(' → ') || 'nothing';
	}
	if (typeof value === 'number' && ['x', 'y', 'z'].includes(name)) return `${value.toFixed(2)} m`;
	if (name === 'photo') return 'a photo';
	if (name.endsWith('AtMs')) return new Date(value as number).toLocaleString('en-GB');
	if (name === 'status') return STATUSES[value as keyof typeof STATUSES] ?? String(value);
	if (Array.isArray(value)) return value.join(', ') || 'nothing';
	return String(value);
}
