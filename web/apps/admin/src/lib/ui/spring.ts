/** Where an animation counts as over, as in Compose. */
const REST = 0.01;
const SAMPLES = 40;

/**
 * A Compose spring as a CSS easing and how long it takes, for something that moves by `change` and
 * swings past its end (`damping` below 1).
 */
export function spring(damping: number, stiffness: number, change = 1) {
	const pace = Math.sqrt(stiffness);
	const swing = pace * Math.sqrt(1 - damping ** 2);
	const seconds = Math.log(change / (REST * Math.sqrt(1 - damping ** 2))) / (damping * pace);
	const at = (t: number) =>
		1 -
		Math.exp(-damping * pace * t) *
			(Math.cos(swing * t) + ((damping * pace) / swing) * Math.sin(swing * t));
	const points = Array.from({ length: SAMPLES }, (_, i) => at((i / SAMPLES) * seconds).toFixed(4));
	return { duration: 1000 * seconds, easing: `linear(${points.join(', ')}, 1)` };
}

/** Compose's FastOutSlowInEasing. */
export const FAST_OUT_SLOW_IN = 'cubic-bezier(0.4, 0, 0.2, 1)';
