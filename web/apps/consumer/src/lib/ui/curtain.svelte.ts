class Curtain {
	/** Whether the app lock covers the app: no message and no dialog of the app comes over it. */
	down = $state(false);
}

export const curtain = new Curtain();
