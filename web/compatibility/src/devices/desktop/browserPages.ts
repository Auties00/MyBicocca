// The browser's own pages (chrome://policy, chrome://version, Firefox's policy service) read as text,
// and the policies provisioning wrote (policies.ts) checked on them.
import { setTimeout as delay } from 'node:timers/promises';
import type { Engine } from './capabilities.ts';
import { checkpoint } from '../../core/lease.ts';
import { elementId } from './scripts.ts';

type Session = WebdriverIO.Browser;

/** Policies each browser must show active once provisioning wrote them (`checkPolicies`). */
const EXPECTED_POLICIES: Record<'chromium' | 'firefox', string[]> = {
	chromium: ['TranslateEnabled', 'PasswordManagerEnabled', 'BrowserSignin'],
	firefox: ['PasswordManagerEnabled', 'OfferToSaveLogins', 'DisableTelemetry']
};

/** Whether a policy page's text shows each expected policy; returns the missing ones. */
export function missingPolicies(text: string, expected: string[]): string[] {
	return expected.filter((name) => !new RegExp(`(^|\\W)${name}(\\W|$)`).test(text));
}

/**
 * The policies chrome://policy does not show active: missing, or with a status other than OK (an
 * error, ignored, a conflict). Each row reads name, value, scope, level and status in its text; the
 * status is looked for in the lines after the name.
 */
export function inactivePolicies(text: string, expected: string[]): string[] {
	const lines = text
		.split('\n')
		.map((line) => line.trim())
		.filter(Boolean);
	const trouble =
		/error|errore|ignor|warning|avviso|conflict|conflitto|deprecat|obsolet|unknown|sconosciut|non valid|invalid/i;
	return expected.filter((name) => {
		const at = lines.indexOf(name);
		if (at < 0) return true;
		for (const line of lines.slice(at + 1, at + 14)) {
			if (/^ok$/i.test(line)) return false;
			if (trouble.test(line) || expected.includes(line)) return true;
		}
		return true;
	});
}

/** What reading the browser's pages needs of the device. */
interface PageReader {
	readonly engine: Engine;
	live(): Session;
	/** Makes a window the session's current one. */
	select(handle: string): Promise<void>;
	/** Makes the page's window the current one again, after the current one closed. */
	home(): Promise<void>;
}

/** Fails unless the browser shows provisioning's policies active. Opera reads none (known). */
export async function checkPolicies(reader: PageReader, browser: string) {
	if (reader.engine === 'safari' || browser === 'opera') return;
	const firefox = reader.engine === 'firefox';
	const text = await readPage(reader, firefox ? 'about:policies' : 'chrome://policy');
	// Firefox's policy service lists only the policies in effect; chrome://policy lists each with
	// its status.
	const missing = firefox
		? missingPolicies(text, EXPECTED_POLICIES.firefox)
		: inactivePolicies(text, EXPECTED_POLICIES.chromium);
	if (missing.length)
		throw Error(`The browser does not show these policies active: ${missing.join(', ')}`);
}

/** The text of one of the browser's own pages, shadow roots included, read in a tab of its own. */
export async function readPage(reader: PageReader, url: string): Promise<string> {
	if (reader.engine === 'firefox' && url === 'about:policies') return firefoxPolicies(reader.live());
	const s = reader.live();
	const tab = await s.createWindow('tab');
	await reader.select(tab.handle);
	try {
		// A page that does not load is an error to see, not an empty text.
		await s.navigateTo(url);
		let text = '';
		// These pages fill in their tables after loading: read until two readings agree.
		for (let i = 0; i < 20; i++) {
			checkpoint();
			await delay(250);
			const now =
				reader.engine === 'chromium'
					? await domText(s)
					: await s.getElementText(elementId(await s.findElement('css selector', 'body')));
			if (now && now === text) break;
			text = now;
		}
		return text;
	} finally {
		await s.closeWindow().catch(() => {});
		await reader.home();
	}
}

/**
 * Firefox's active policies, by name, from its policy service: WebDriver may not open
 * about:policies. Read in the chrome context, which `-remote-allow-system-access` opens.
 */
async function firefoxPolicies(s: Session): Promise<string> {
	await s.setMozContext('chrome');
	try {
		return (await s.executeScript(
			'return Object.keys(Services.policies.getActivePolicies() || {}).join("\\n")',
			[]
		)) as string;
	} finally {
		await s.setMozContext('content');
	}
}

/** A Chromium page's text through CDP, into shadow roots and frames, which WebDriver's text skips. */
async function domText(s: Session): Promise<string> {
	type Node = {
		nodeType: number;
		nodeName: string;
		nodeValue?: string;
		children?: Node[];
		shadowRoots?: Node[];
		contentDocument?: Node;
	};
	const { root } = (await s.sendCommandAndGetResult('DOM.getDocument', {
		depth: -1,
		pierce: true
	})) as { root: Node };
	const parts: string[] = [];
	const walk = (node: Node) => {
		if (node.nodeName === 'SCRIPT' || node.nodeName === 'STYLE' || node.nodeName === 'TEMPLATE')
			return;
		if (node.nodeType === 3 && node.nodeValue?.trim()) parts.push(node.nodeValue.trim());
		for (const child of [
			...(node.shadowRoots ?? []),
			...(node.children ?? []),
			...(node.contentDocument ? [node.contentDocument] : [])
		])
			walk(child);
	};
	walk(root);
	return parts.join('\n');
}
