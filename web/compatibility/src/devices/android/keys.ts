// Android's key codes, as `input keyevent` and `mobile: pressKey` take them.

/** By the names the suite presses them with. */
export const KEYCODES: Record<string, number> = {
	Enter: 66,
	Backspace: 67,
	Tab: 61,
	Escape: 111,
	ArrowUp: 19,
	ArrowDown: 20,
	ArrowLeft: 21,
	ArrowRight: 22,
	' ': 62,
	Home: 122,
	End: 123,
	Delete: 112
};
export const BACK = 4;
export const PASTE = 279;
/** KEYCODE_V and META_CTRL_ON | META_CTRL_LEFT_ON: Ctrl+V. */
export const KEY_V = 50;
export const META_CTRL = 0x1000 | 0x2000;
/** KEYCODE_TAB and META_SHIFT_ON | META_SHIFT_LEFT_ON: Shift+Tab. */
export const KEY_TAB = 61;
export const META_SHIFT = 0x1 | 0x40;
export const MOVE_END = 123;
export const DEL = 67;
