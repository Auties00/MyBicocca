import type { SHAPES } from '#lib/ui/shapes.ts';

/** A large shape behind a card, cut off by its edge. */
interface Behind {
	shape: keyof typeof SHAPES;
	size: number;
	/** From the card's top, right, bottom and left. */
	inset: string;
	/** Its angle at first, as it turns slowly. */
	turn: number;
	/** How much of `tint` comes through; more than a tenth would disturb the text. */
	strength: number;
	tint: string;
}

interface Look {
	ground: string;
	edge: string;
	behind: readonly Behind[];
}

const at = (
	shape: Behind['shape'],
	size: number,
	inset: string,
	turn: number,
	strength: number,
	tint: string
): Behind => ({ shape, size, inset, turn, strength, tint });

const ROSE = 'var(--accent-text)';
const DUSK = 'var(--app-secondary)';
const PALE = 'var(--on-container)';
const SAND = 'var(--warning)';

const services = (tint: string) => [
	at('clover8', 192, 'auto -56px -56px auto', 22, 0.06, tint),
	at('cookie9', 160, '-64px auto auto -64px', -14, 0.04, tint)
];

/** A tint and shapes of its own for every card of the home page and the page behind it. */
export const LOOKS = {
	news: {
		ground: 'linear-gradient(135deg, #271117, #190c10)',
		edge: '#461e29',
		behind: [
			at('softBurst', 144, '-48px auto auto -40px', 12, 0.045, ROSE),
			at('cookie6', 144, 'auto 33% -64px auto', -18, 0.035, ROSE)
		]
	},
	labs: {
		ground: 'linear-gradient(160deg, #241117, #180b0f 55%, #201015)',
		edge: '#3b1a22',
		behind: [
			at('clover4', 256, 'auto auto -96px -80px', 18, 0.042, ROSE),
			at('pentagon', 176, '-64px -56px auto auto', -22, 0.038, DUSK)
		]
	},
	app: {
		ground: 'linear-gradient(155deg, #2d111a, #1a0d10 68%)',
		edge: '#481c29',
		behind: [
			at('clover4', 200, '-52px -52px auto auto', 0, 0.055, ROSE),
			at('cookie6', 160, 'auto auto -64px -56px', -20, 0.04, ROSE)
		]
	},
	actions: {
		ground: 'linear-gradient(155deg, #2b1a10, #1a0d10 68%)',
		edge: '#4a2c1b',
		behind: [
			at('cookie6', 192, '-56px -48px auto auto', 10, 0.05, SAND),
			at('sunny', 144, 'auto auto -56px -48px', -16, 0.035, ROSE)
		]
	},
	fair: {
		ground: 'linear-gradient(155deg, #2d220d, #1a0d10 68%)',
		edge: '#4d3a16',
		behind: services('var(--figure-fair)')
	},
	good: {
		ground: 'linear-gradient(155deg, #13291d, #1a0d10 68%)',
		edge: '#1f4530',
		behind: services('var(--success)')
	},
	quiet: {
		ground: 'linear-gradient(155deg, #281520, #1a0d10 68%)',
		edge: '#422332',
		behind: services(DUSK)
	},
	bad: {
		ground: 'linear-gradient(155deg, #3c1710, #1a0d10 68%)',
		edge: '#61261a',
		behind: services('var(--danger)')
	},
	message: {
		ground: 'linear-gradient(135deg, #551225, #340c18)',
		edge: '#7d1733',
		behind: [
			at('verySunny', 176, 'auto -40px -56px auto', 16, 0.075, PALE),
			at('puffyDiamond', 128, '-56px auto auto 33%', -20, 0.045, PALE)
		]
	},
	silent: {
		ground: 'var(--surface)',
		edge: 'var(--border)',
		behind: [
			at('verySunny', 176, 'auto -40px -56px auto', 16, 0.04, PALE),
			at('puffyDiamond', 128, '-56px auto auto 33%', -20, 0.03, PALE)
		]
	},
	pulls: {
		ground: 'linear-gradient(160deg, #22111a, #190d10 70%)',
		edge: '#3a1b26',
		behind: [
			at('puffyDiamond', 208, 'auto -64px -64px auto', 24, 0.048, DUSK),
			at('cookie4', 144, '-56px auto auto -56px', -15, 0.035, ROSE)
		]
	},
	activity: {
		ground: 'linear-gradient(160deg, #241316, #190d10 70%)',
		edge: '#3b1c20',
		behind: [
			at('clover8', 192, '-56px -64px auto auto', -18, 0.048, ROSE),
			at('pentagon', 160, 'auto auto -56px -48px', 25, 0.038, SAND)
		]
	},
	support: {
		ground: 'linear-gradient(150deg, #271612, #1a0d10 74%)',
		edge: '#42221a',
		behind: [
			at('cookie4', 144, '-40px -40px auto auto', 20, 0.052, SAND),
			at('pentagon', 112, 'auto auto -48px -40px', -12, 0.038, ROSE)
		]
	},
	people: {
		ground: 'linear-gradient(150deg, #26131d, #1a0d10 74%)',
		edge: '#401e2e',
		behind: [
			at('flower', 160, 'auto -48px -48px auto', 14, 0.055, DUSK),
			at('sunny', 128, '-40px auto auto -40px', -18, 0.038, '#d8b4fe')
		]
	},
	permissions: {
		ground: 'linear-gradient(150deg, #211426, #1a0d10 74%)',
		edge: '#3a2143',
		behind: [
			at('cookie4', 192, '-56px -48px auto auto', 20, 0.05, '#d8b4fe'),
			at('cookie9', 144, 'auto auto -56px -48px', -12, 0.035, DUSK)
		]
	},
	recordings: {
		ground: 'linear-gradient(150deg, #28111a, #190c10 74%)',
		edge: '#421b27',
		behind: [
			at('clover8', 192, '-56px -56px auto auto', 14, 0.05, DUSK),
			at('cookie6', 144, 'auto auto -56px -48px', -12, 0.035, ROSE)
		]
	}
} as const satisfies Record<string, Look>;

export type LookName = keyof typeof LOOKS;
