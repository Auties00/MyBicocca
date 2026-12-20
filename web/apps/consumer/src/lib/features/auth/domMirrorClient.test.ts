import { describe, expect, it } from 'vitest';
import { elementOfTarget, probeSandboxBlocksParentListeners } from './domMirrorClient.ts';

describe('probeSandboxBlocksParentListeners', () => {
	it('returns false when parent-attached listeners fire (Chromium/Firefox behavior)', () => {
		const target = new EventTarget();
		const fakeIframe = {
			contentDocument: target
		} as unknown as HTMLIFrameElement;

		expect(probeSandboxBlocksParentListeners(fakeIframe)).toBe(false);
	});

	it('returns true when sandbox silently suppresses listeners (WebKit/Safari behavior)', () => {
		const fakeDoc = {
			addEventListener() {},
			dispatchEvent() {
				return true;
			},
			removeEventListener() {}
		};
		const fakeIframe = {
			contentDocument: fakeDoc
		} as unknown as HTMLIFrameElement;

		expect(probeSandboxBlocksParentListeners(fakeIframe)).toBe(true);
	});

	it('returns false when contentDocument is null or throws', () => {
		expect(
			probeSandboxBlocksParentListeners({ contentDocument: null } as unknown as HTMLIFrameElement)
		).toBe(false);

		const throwingIframe = {
			get contentDocument() {
				throw new Error('blocked');
			}
		} as unknown as HTMLIFrameElement;
		expect(probeSandboxBlocksParentListeners(throwingIframe)).toBe(false);
	});
});

describe('elementOfTarget', () => {
	it('returns element nodes directly and resolves text nodes to their parentElement', () => {
		const el = { nodeType: 1 } as unknown as Element;
		const textNode = { nodeType: 3, parentElement: el } as unknown as EventTarget;
		const detachedText = { nodeType: 3, parentElement: null } as unknown as EventTarget;

		expect(elementOfTarget(el)).toBe(el);
		expect(elementOfTarget(textNode)).toBe(el);
		expect(elementOfTarget(detachedText)).toBeNull();
		expect(elementOfTarget(null)).toBeNull();
	});
});
