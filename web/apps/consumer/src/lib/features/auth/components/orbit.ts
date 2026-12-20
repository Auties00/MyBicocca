/** The steps whose preview floats Android's onboarding artwork around it. */
export type OrbitScene =
	| 'welcome'
	| 'language'
	| 'friends'
	| 'complete'
	| 'mensa'
	| 'affluences'
	| 'coffeecapp'
	| 'esse3'
	| 'elearning'
	| 'protection';

export type OrbitIcon =
	| 'calendar'
	| 'bell'
	| 'lock'
	| 'play'
	| 'book'
	| 'graduation'
	| 'globe'
	| 'translate'
	| 'coffee'
	| 'drop'
	| 'nfc'
	| 'card'
	| 'users'
	| 'qr';

/**
 * One piece of the floating set. [x] and [y] place its centre, in percent of the preview's stage;
 * [size] is its diameter in percent of the stage's width.
 */
export type OrbitBadge = {
	x: number;
	y: number;
	size: number;
	delay: number;
	duration: number;
} & ({ art: string } | { icon: OrbitIcon } | { grade: string });

const MENSA = '/assets/mensa/art';
const LIBRARY = '/assets/library/art';

export const ORBIT_BADGES: Record<OrbitScene, readonly OrbitBadge[]> = {
	welcome: [
		{ art: `${MENSA}/mensa_art_pasta_tomato.svg`, x: 8, y: 16, size: 15, delay: 0, duration: 7 },
		{ art: `${MENSA}/mensa_art_pizza.svg`, x: 84, y: 8, size: 14, delay: -2, duration: 8 },
		{
			art: `${MENSA}/mensa_art_takeaway_bag.svg`,
			x: 90,
			y: 46,
			size: 14,
			delay: -4,
			duration: 6.5
		},
		{
			art: `${LIBRARY}/library_art_book_stack.svg`,
			x: 5,
			y: 56,
			size: 15,
			delay: -1,
			duration: 7.5
		},
		{ art: `${LIBRARY}/library_art_desk.svg`, x: 16, y: 86, size: 13, delay: -3, duration: 8.5 },
		{
			art: `${LIBRARY}/library_art_zone_chair_blue.svg`,
			x: 82,
			y: 82,
			size: 15,
			delay: -5,
			duration: 7
		},
		{ icon: 'play', x: 40, y: 2, size: 9, delay: -2.5, duration: 6 },
		{ icon: 'calendar', x: 62, y: 94, size: 9, delay: -4.5, duration: 7.5 },
		{ icon: 'bell', x: 95, y: 22, size: 9, delay: -1.5, duration: 6.8 },
		{ icon: 'lock', x: 1, y: 30, size: 9, delay: -3.5, duration: 8 }
	],
	complete: [
		{ icon: 'calendar', x: 10, y: 12, size: 11, delay: 0, duration: 7 },
		{ art: `${MENSA}/mensa_art_salad.svg`, x: 93, y: 34, size: 14, delay: -2, duration: 8 },
		{
			art: `${LIBRARY}/library_art_zone_chair_green.svg`,
			x: 90,
			y: 68,
			size: 14,
			delay: -4,
			duration: 6.5
		},
		{ art: `${LIBRARY}/library_art_carrel.svg`, x: 6, y: 66, size: 14, delay: -1, duration: 7.5 },
		{ icon: 'bell', x: 50, y: 96, size: 9, delay: -3, duration: 8.5 },
		{
			art: `${MENSA}/mensa_art_takeaway_bag_simple.svg`,
			x: 78,
			y: 92,
			size: 13,
			delay: -5,
			duration: 7
		}
	],
	mensa: [
		{ art: `${MENSA}/mensa_art_tray_cutlery.svg`, x: 8, y: 14, size: 15, delay: 0, duration: 7 },
		{ art: `${MENSA}/mensa_art_tray_bread.svg`, x: 86, y: 12, size: 15, delay: -2, duration: 8 },
		{ art: `${MENSA}/mensa_art_tray_apple.svg`, x: 90, y: 58, size: 14, delay: -4, duration: 6.5 },
		{
			art: `${MENSA}/mensa_art_drink_cola_still.svg`,
			x: 6,
			y: 72,
			size: 14,
			delay: -1,
			duration: 7.5
		},
		{ art: `${MENSA}/mensa_art_salad.svg`, x: 22, y: 92, size: 13, delay: -3, duration: 8.5 }
	],
	affluences: [
		{ art: `${LIBRARY}/library_art_armchair.svg`, x: 8, y: 16, size: 16, delay: 0, duration: 7 },
		{ art: `${LIBRARY}/library_art_bookshelf.svg`, x: 88, y: 12, size: 15, delay: -2, duration: 8 },
		{ art: `${LIBRARY}/library_art_desk.svg`, x: 90, y: 62, size: 15, delay: -4, duration: 6.5 },
		{
			art: `${LIBRARY}/library_art_book_stack.svg`,
			x: 6,
			y: 70,
			size: 14,
			delay: -1,
			duration: 7.5
		},
		{
			art: `${LIBRARY}/library_art_zone_chair_orange.svg`,
			x: 60,
			y: 94,
			size: 13,
			delay: -3,
			duration: 8.5
		}
	],
	language: [
		{ icon: 'translate', x: 10, y: 16, size: 12, delay: 0, duration: 7 },
		{ icon: 'globe', x: 88, y: 18, size: 11, delay: -2, duration: 8 },
		{ icon: 'calendar', x: 90, y: 72, size: 10, delay: -4, duration: 6.5 }
	],
	friends: [
		{ icon: 'users', x: 10, y: 16, size: 12, delay: 0, duration: 7 },
		{ icon: 'qr', x: 88, y: 20, size: 12, delay: -2, duration: 8 },
		{ icon: 'calendar', x: 90, y: 72, size: 10, delay: -4, duration: 6.5 }
	],
	coffeecapp: [
		{ icon: 'coffee', x: 10, y: 14, size: 12, delay: 0, duration: 7 },
		{ icon: 'nfc', x: 88, y: 18, size: 11, delay: -2, duration: 8 },
		{ icon: 'drop', x: 90, y: 70, size: 10, delay: -4, duration: 6.5 },
		{ icon: 'card', x: 6, y: 74, size: 10, delay: -1, duration: 7.5 }
	],
	esse3: [
		{ grade: '30L', x: 4, y: 8, size: 11, delay: 0, duration: 7 },
		{ icon: 'graduation', x: 88, y: 14, size: 11, delay: -2, duration: 8 },
		{ icon: 'calendar', x: 90, y: 70, size: 11, delay: -4, duration: 6.5 }
	],
	elearning: [
		{ icon: 'play', x: 10, y: 16, size: 11, delay: 0, duration: 7 },
		{ icon: 'book', x: 88, y: 20, size: 12, delay: -2, duration: 8 },
		{
			art: `${LIBRARY}/library_art_book_stack.svg`,
			x: 86,
			y: 74,
			size: 15,
			delay: -4,
			duration: 6.5
		}
	],
	protection: [
		{ icon: 'lock', x: 10, y: 16, size: 12, delay: 0, duration: 7 },
		{ icon: 'bell', x: 88, y: 18, size: 11, delay: -2, duration: 8 }
	]
};
