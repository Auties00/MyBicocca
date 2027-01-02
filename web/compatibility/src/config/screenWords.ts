// A screen configuration in words, as the report names it; each platform adds what only it knows.
import type { Screen } from './schema.ts';

/** What a platform knows beyond the configuration. */
export interface ScreenFacts {
	/** Words before the configuration's own (an emulator's size, a content size). */
	lead?: readonly string[];
	/** The density a display size comes to, named with it. */
	displayDpi?: number;
}

export function describeScreen(screen: Screen | undefined, facts: ScreenFacts = {}) {
	if (!screen) return '';
	const parts: string[] = [...(facts.lead ?? [])];
	if (screen.size) parts.push(screen.size);
	if (screen.density) parts.push(`${screen.density} dpi`);
	if (screen.displaySize)
		parts.push(
			`display ${screen.displaySize}${facts.displayDpi ? ` (${facts.displayDpi} dpi)` : ''}`
		);
	if (screen.navigation) parts.push(screen.navigation === 'gestural' ? 'gestures' : '3 buttons');
	if (screen.cutout && screen.cutout !== 'none') parts.push(`${screen.cutout} cutout`);
	parts.push(`text ${Math.round(screen.text * 100)}%`);
	parts.push(screen.dark ? 'dark' : 'light');
	if (screen.turned) parts.push('landscape');
	if (screen.bars) parts.push(`bars ${screen.bars}`);
	if (screen.posture) parts.push(screen.posture);
	return parts.join(', ');
}
