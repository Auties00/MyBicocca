import IconQuiet from '~icons/material-symbols/bedtime';
import IconGood from '~icons/material-symbols/check';
import IconBad from '~icons/material-symbols/warning';

/** How the services do, as a shape that can be told apart without its colour. */
export const EMBLEMS = {
	good: { shape: 'cookie9', icon: IconGood },
	quiet: { shape: 'cookie6', icon: IconQuiet },
	bad: { shape: 'softBurst', icon: IconBad }
} as const;
