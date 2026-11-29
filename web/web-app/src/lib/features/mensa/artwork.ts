import { androidDishDrawings } from './androidDishDrawings.ts';
import { resolveMenuKind } from './model.ts';

const root = `${import.meta.env.BASE_URL}assets/mensa`;
const MENSA_MENU_CARD_FILES: Record<string, string> = {
	'bar-U3': 'mensa_menu_card_u3bar.svg',
	'bar-U6': 'mensa_menu_card_u6bar.svg',
	'bar-U12': 'mensa_menu_card_u12bar.svg',
	'gluten_free-U6': 'mensa_menu_card_u6gf.svg',
	'gluten_free-U12': 'mensa_menu_card_u12gf.svg',
	'canteen-U6': 'mensa_menu_card_u6.svg',
	'canteen-U12': 'mensa_menu_card_u12.svg'
};

export const MENSA_TRAY_ART = {
	cutlery: `${root}/art/mensa_art_tray_cutlery.svg`,
	bread: `${root}/art/mensa_art_tray_bread.svg`,
	apple: `${root}/art/mensa_art_tray_apple.svg`
} as const;

export const MENSA_BAG_ART = {
	bag: `${root}/art/mensa_art_takeaway_bag.svg`,
	simple: `${root}/art/mensa_art_takeaway_bag_simple.svg`
} as const;

export function menuCardArtUrl(
	place: { isCanteen: boolean; building: string },
	menuId?: number,
	menuName = ''
): string {
	const building = place.building.toUpperCase();
	const kind = !place.isCanteen ? 'bar' : resolveMenuKind(menuId, menuName);
	const key =
		kind === 'bar'
			? `bar-${building}`
			: kind === 'gluten_free'
				? `gluten_free-${building === 'U6' ? 'U6' : 'U12'}`
				: `canteen-${building === 'U6' ? 'U6' : 'U12'}`;
	const file = MENSA_MENU_CARD_FILES[key] ?? 'mensa_menu_card_u12.svg';
	return `${root}/menus/${file}`;
}
const allergenFiles: Record<number, string> = {
	2: 'crustaceans',
	3: 'egg',
	4: 'fish',
	5: 'peanut',
	6: 'soy',
	7: 'milk',
	9: 'celery',
	10: 'mustard',
	11: 'sesame',
	13: 'lupin',
	14: 'molluscs',
	18: 'pork',
	24: 'sulphites',
	37: 'wheat',
	38: 'pistachio',
	39: 'macadamia',
	40: 'pecan',
	41: 'brazil_nut',
	42: 'cashew',
	43: 'walnut',
	44: 'hazelnut',
	45: 'almond',
	46: 'spelt',
	47: 'khorasan',
	48: 'rye',
	49: 'barley',
	50: 'oats'
};

export function allergenIconUrl(id: number): string {
	return `${root}/allergens/ic_allergen_${allergenFiles[id] ?? 'generic'}.svg`;
}

const nameRules: Array<[RegExp, string]> = [
	[/\bpoke\b|\binsalat|verdura cruda/, 'salad'],
	[/\bpizza\b/, 'pizza'],
	[/\b(panin|toast|tramezzin|piadina|schiacciata|focaccia|rotolo)/, 'sandwich'],
	[/^(crema|minestr|passato|vellutata|zuppa)|\be fagioli\b|\bin umido\b/, 'soup'],
	[/\b(pesto|portofino|noci)\b|\bpasta\b.*\bzucchine\b/, 'pasta_pesto'],
	[/\b(pasta|spaghett|penne|fusilli|rigatoni|tagliatell|pizzoccheri)/, 'pasta_tomato'],
	[/\brisott|\briso\b/, 'risotto'],
	[/\b(lasagn|gnocch|cannelloni|sformato|flan|tortino|sfoglia|polenta)\b/, 'lasagna'],
	[
		/\bvegetarian|\b(verdur|broccol|carot|cavol|fagiolini|finocch|funghi|piselli|spinaci|melanzan|biete|verza|asparag|carciof|peperon|legumi)/,
		'vegetables'
	],
	[/\b(pesce|salmone|merluzzo|tonno|orata|branzino|calamar|scorfano|sgombro|trota|gamber)/, 'fish'],
	[/\b(pollo|tacchino|fusi|cosce|fesa)\b/, 'poultry'],
	[
		/\b(manzo|vitello|maiale|arrosto|polpett|cotoletta|bresaola|affettato|salsiccia|griglia|prosciutto|speck|salame|porchetta|mortadella|wurstel)/,
		'meat'
	],
	[
		/\b(formaggio|uova|frittata|tofu|mozzarella|ricotta|zola|feta|fontina|farinata)\b/,
		'eggs_cheese'
	],
	[/\bpatat|\brosticciata\b/, 'potatoes'],
	[/\b(frutta|macedonia|mela|banana|arancia|pera)\b/, 'fruit'],
	[/\b(yogurt|budino|torta|dolce|muffin|dessert|tiramisu|gelato)\b/, 'dessert'],
	[/\b(pane|grissini|cracker|bocconcino)\b/, 'bread'],
	[/\b(acqua|bibita|caff|succo|birra|vino|cola)/, 'drink']
];

export function dishIllustrationUrl(dishId: number, name: string, courseId?: number): string {
	const mapped = androidDishDrawings[dishId];
	if (mapped) return `${root}/dishes/mensa_dish_${mapped}.svg`;
	const normalized = name
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase();
	const art =
		nameRules.find(([pattern]) => pattern.test(normalized))?.[1] ??
		(
			{
				1: 'pasta_tomato',
				2: 'meat',
				4: 'vegetables',
				6: 'dessert',
				7: 'bread',
				9: 'drink_cola_still',
				12: 'pizza',
				13: 'sandwich',
				14: 'risotto',
				17: 'salad'
			} as Record<number, string>
		)[courseId ?? -1] ??
		'risotto';
	return `${root}/art/mensa_art_${art}.svg`;
}
