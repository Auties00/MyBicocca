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
 * One piece of the floating set. It hangs on an [edge] of the preview's frame, so that it covers
 * none of the words in it: [at] is its place along that edge, from the top or the start, and
 * [size] its diameter, both in percent of the frame. Those above and below show only beside the
 * step's words, where nothing else stands there.
 */
export type OrbitBadge = {
	edge: 'left' | 'right' | 'top' | 'bottom';
	at: number;
	size: number;
	delay: number;
	duration: number;
} & ({ art: string } | { icon: OrbitIcon } | { grade: string });

const MENSA = '/assets/mensa/art';
const LIBRARY = '/assets/library/art';

export const ORBIT_BADGES: Record<OrbitScene, readonly OrbitBadge[]> = {
	welcome: [
		{
			art: `${MENSA}/mensa_art_pasta_tomato.svg`,
			edge: 'left',
			at: 14,
			size: 12,
			delay: 0,
			duration: 7
		},
		{ art: `${MENSA}/mensa_art_pizza.svg`, edge: 'top', at: 80, size: 12, delay: -2, duration: 8 },
		{
			art: `${MENSA}/mensa_art_takeaway_bag.svg`,
			edge: 'right',
			at: 46,
			size: 12,
			delay: -4,
			duration: 6.5
		},
		{
			art: `${LIBRARY}/library_art_book_stack.svg`,
			edge: 'left',
			at: 62,
			size: 12,
			delay: -1,
			duration: 7.5
		},
		{
			art: `${LIBRARY}/library_art_desk.svg`,
			edge: 'bottom',
			at: 18,
			size: 12,
			delay: -3,
			duration: 8.5
		},
		{
			art: `${LIBRARY}/library_art_zone_chair_blue.svg`,
			edge: 'right',
			at: 74,
			size: 12,
			delay: -5,
			duration: 7
		},
		{ icon: 'play', edge: 'top', at: 42, size: 8, delay: -2.5, duration: 6 },
		{ icon: 'calendar', edge: 'bottom', at: 62, size: 8, delay: -4.5, duration: 7.5 },
		{ icon: 'bell', edge: 'right', at: 20, size: 8, delay: -1.5, duration: 6.8 },
		{ icon: 'lock', edge: 'left', at: 38, size: 8, delay: -3.5, duration: 8 }
	],
	complete: [
		{ icon: 'calendar', edge: 'left', at: 20, size: 9, delay: 0, duration: 7 },
		{
			art: `${MENSA}/mensa_art_salad.svg`,
			edge: 'right',
			at: 28,
			size: 12,
			delay: -2,
			duration: 8
		},
		{
			art: `${LIBRARY}/library_art_zone_chair_green.svg`,
			edge: 'right',
			at: 68,
			size: 12,
			delay: -4,
			duration: 6.5
		},
		{
			art: `${LIBRARY}/library_art_carrel.svg`,
			edge: 'left',
			at: 64,
			size: 12,
			delay: -1,
			duration: 7.5
		},
		{ icon: 'bell', edge: 'bottom', at: 48, size: 8, delay: -3, duration: 8.5 },
		{
			art: `${MENSA}/mensa_art_takeaway_bag_simple.svg`,
			edge: 'bottom',
			at: 78,
			size: 11,
			delay: -5,
			duration: 7
		}
	],
	mensa: [
		{
			art: `${MENSA}/mensa_art_tray_cutlery.svg`,
			edge: 'left',
			at: 18,
			size: 12,
			delay: 0,
			duration: 7
		},
		{
			art: `${MENSA}/mensa_art_tray_bread.svg`,
			edge: 'top',
			at: 82,
			size: 12,
			delay: -2,
			duration: 8
		},
		{
			art: `${MENSA}/mensa_art_tray_apple.svg`,
			edge: 'right',
			at: 56,
			size: 12,
			delay: -4,
			duration: 6.5
		},
		{
			art: `${MENSA}/mensa_art_drink_cola_still.svg`,
			edge: 'left',
			at: 68,
			size: 12,
			delay: -1,
			duration: 7.5
		},
		{
			art: `${MENSA}/mensa_art_salad.svg`,
			edge: 'bottom',
			at: 24,
			size: 11,
			delay: -3,
			duration: 8.5
		}
	],
	affluences: [
		{
			art: `${LIBRARY}/library_art_armchair.svg`,
			edge: 'left',
			at: 18,
			size: 12,
			delay: 0,
			duration: 7
		},
		{
			art: `${LIBRARY}/library_art_bookshelf.svg`,
			edge: 'top',
			at: 84,
			size: 12,
			delay: -2,
			duration: 8
		},
		{
			art: `${LIBRARY}/library_art_desk.svg`,
			edge: 'right',
			at: 60,
			size: 12,
			delay: -4,
			duration: 6.5
		},
		{
			art: `${LIBRARY}/library_art_book_stack.svg`,
			edge: 'left',
			at: 68,
			size: 12,
			delay: -1,
			duration: 7.5
		},
		{
			art: `${LIBRARY}/library_art_zone_chair_orange.svg`,
			edge: 'bottom',
			at: 60,
			size: 11,
			delay: -3,
			duration: 8.5
		}
	],
	language: [
		{ icon: 'translate', edge: 'left', at: 20, size: 10, delay: 0, duration: 7 },
		{ icon: 'globe', edge: 'right', at: 24, size: 10, delay: -2, duration: 8 },
		{ icon: 'calendar', edge: 'right', at: 70, size: 9, delay: -4, duration: 6.5 }
	],
	friends: [
		{ icon: 'users', edge: 'left', at: 20, size: 10, delay: 0, duration: 7 },
		{ icon: 'qr', edge: 'right', at: 24, size: 10, delay: -2, duration: 8 },
		{ icon: 'calendar', edge: 'right', at: 70, size: 9, delay: -4, duration: 6.5 }
	],
	coffeecapp: [
		{ icon: 'coffee', edge: 'left', at: 20, size: 10, delay: 0, duration: 7 },
		{ icon: 'nfc', edge: 'right', at: 24, size: 10, delay: -2, duration: 8 },
		{ icon: 'drop', edge: 'right', at: 68, size: 9, delay: -4, duration: 6.5 },
		{ icon: 'card', edge: 'left', at: 70, size: 9, delay: -1, duration: 7.5 }
	],
	esse3: [
		{ grade: '30L', edge: 'left', at: 20, size: 10, delay: 0, duration: 7 },
		{ icon: 'graduation', edge: 'right', at: 24, size: 10, delay: -2, duration: 8 },
		{ icon: 'calendar', edge: 'right', at: 68, size: 9, delay: -4, duration: 6.5 }
	],
	elearning: [
		{ icon: 'play', edge: 'left', at: 20, size: 10, delay: 0, duration: 7 },
		{ icon: 'book', edge: 'right', at: 24, size: 10, delay: -2, duration: 8 },
		{
			art: `${LIBRARY}/library_art_book_stack.svg`,
			edge: 'right',
			at: 70,
			size: 12,
			delay: -4,
			duration: 6.5
		}
	],
	protection: [
		{ icon: 'lock', edge: 'left', at: 20, size: 10, delay: 0, duration: 7 },
		{ icon: 'bell', edge: 'right', at: 24, size: 10, delay: -2, duration: 8 }
	]
};
