const pictures: Record<string, string> = import.meta.glob('./*.webp', {
	eager: true,
	query: '?url&no-inline',
	import: 'default'
});

const pictureOf = (file: string) => pictures[`./${file}.webp`];

/**
 * How a model code starts, what the phone is called in shops, and the drawing that shows it best.
 * Pixels aren't here: their code is already their name.
 */
const KNOWN: [code: string, name: string, picture: string][] = [
	['SM-S938', 'Galaxy S25 Ultra', 'galaxy_s25_ultra'],
	['SM-S936', 'Galaxy S25+', 'galaxy_s23_plus'],
	['SM-S931', 'Galaxy S25', 'galaxy_s23'],
	['SM-S928', 'Galaxy S24 Ultra', 'galaxy_s24_ultra'],
	['SM-S926', 'Galaxy S24+', 'galaxy_s23_plus'],
	['SM-S921', 'Galaxy S24', 'galaxy_s23'],
	['SM-S918', 'Galaxy S23 Ultra', 'galaxy_s23_ultra'],
	['SM-S916', 'Galaxy S23+', 'galaxy_s23_plus'],
	['SM-S911', 'Galaxy S23', 'galaxy_s23'],
	['SM-S908', 'Galaxy S22 Ultra', 'galaxy_s22_ultra'],
	['SM-S901', 'Galaxy S22', 'galaxy_s22'],
	['SM-G991', 'Galaxy S21', 'galaxy_s21'],
	['SM-A556', 'Galaxy A55', 'galaxy_a55'],
	['SM-A356', 'Galaxy A35', 'galaxy_a35'],
	['SM-F966', 'Galaxy Z Fold7', 'galaxy_z_fold7'],
	['SM-F956', 'Galaxy Z Fold6', 'galaxy_z_fold6'],
	['SM-F946', 'Galaxy Z Fold5', 'galaxy_z_fold5'],
	['SM-F936', 'Galaxy Z Fold4', 'galaxy_z_fold4'],
	['SM-F766', 'Galaxy Z Flip7', 'galaxy_z_flip7'],
	['SM-F741', 'Galaxy Z Flip6', 'galaxy_z_flip6'],
	['SM-F731', 'Galaxy Z Flip5', 'galaxy_z_flip6'],
	['SM-F721', 'Galaxy Z Flip4', 'galaxy_z_flip4'],
	['LYA-', 'Huawei Mate 20 Pro', 'huawei_mate_20_pro'],
	['MNA-', 'Huawei P60 Pro', 'huawei_p60_pro'],
	['A142', 'Nothing Phone (2a)', 'nothing_phone_2a'],
	['CPH2653', 'OnePlus 13', 'oneplus_13'],
	['CPH2655', 'OnePlus 13', 'oneplus_13'],
	['CPH2581', 'OnePlus 12', 'oneplus_12'],
	['CPH2583', 'OnePlus 12', 'oneplus_12'],
	['CPH2609', 'OnePlus 12R', 'oneplus_12r'],
	['CPH2449', 'OnePlus 11', 'oneplus_11'],
	['CPH2551', 'OnePlus Open', 'oneplus_open'],
	['24129PN74', 'Xiaomi 15', 'xiaomi_15'],
	['24030PN60', 'Xiaomi 14 Ultra', 'xiaomi_14_ultra'],
	['23127PN0C', 'Xiaomi 14', 'xiaomi_14'],
	['XQ-DQ', 'Xperia 1 V', 'xperia_1_v']
];

export interface DeviceLook {
	/** "Galaxy S24 Ultra", or the bare code of a phone that isn't in the list; null if it never said. */
	name: string | null;
	/** A drawing of its back, up to 160 by 240 pixels; null for computers. */
	picture: string | null;
}

/** How to show a paired device that calls itself `model`. */
export function lookOf(model: string | null): DeviceLook {
	if (model === 'computer') return { name: 'Computer', picture: null };
	const unknown = pictureOf('unknown');
	if (model === null) return { name: null, picture: unknown };
	const known = KNOWN.find(([code]) => model.toUpperCase().startsWith(code));
	if (known) return { name: known[1], picture: pictureOf(known[2]) };
	const own = pictureOf(model.toLowerCase().replaceAll(' ', '_'));
	return { name: model, picture: own ?? unknown };
}

/** Every drawing a known phone needs, for the test that they all exist. */
export const KNOWN_PICTURES = KNOWN.map(([code, , picture]) => [code, pictureOf(picture)] as const);
