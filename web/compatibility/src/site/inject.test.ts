import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { inject, scripts, setupScript, type CiSetup } from './inject.ts';

const bundles = { setup: 'SETUP()', page: 'PAGE()' };
const tags =
	'<script src="/__ci/setup.js?7"></script><script>SETUP()</script><script>PAGE()</script>';

describe('inject', () => {
	it('puts the settings, then the setup bundle, then the page bundle, first in the head', () => {
		assert.equal(scripts(bundles, 7), tags);
		assert.equal(
			inject(
				'<!doctype html><html><head lang="x"><script src="/app.js"></script></head></html>',
				bundles,
				7
			),
			`<!doctype html><html><head lang="x">${tags}<script src="/app.js"></script></head></html>`
		);
	});

	it('takes no <header> for the head, and falls back to <html>, the doctype, then the start', () => {
		assert.equal(
			inject('<html><body><header></header>', bundles, 7),
			`<html>${tags}<body><header></header>`
		);
		assert.equal(inject('<!DOCTYPE html><p>', bundles, 7), `<!DOCTYPE html>${tags}<p>`);
		assert.equal(inject('<p>', bundles, 7), `${tags}<p>`);
		assert.equal(inject('<HEAD>', bundles, 7), `<HEAD>${tags}`);
	});

	it('never lets the code close the script element or open a comment in it', () => {
		const html = scripts(
			{
				setup: 'const a = "</script><!--";',
				page: 'const b = /<\\/SCRIPT>|<!--/u;'
			},
			7
		);
		assert.equal(html.match(/<\/script>/gi)?.length, 3);
		assert.ok(!html.includes('<!--'));
		const [, setup, page] = [...html.matchAll(/<script(?: src="[^"]*")?>(.*?)<\/script>/g)].map(
			(m) => m[1]
		);
		// Still the same code: each script evaluates as the original did.
		assert.equal(new Function(setup + 'return a;')(), '</script><!--');
		const expression = new Function(page + 'return b;')() as RegExp;
		assert.ok(expression.test('</SCRIPT>') && expression.test('<!--') && expression.unicode);
	});

	it('writes the settings as a script', () => {
		const setup = { build: 'demo', language: '</script>', generation: 2 } as unknown as CiSetup;
		const script = setupScript(setup);
		const window = {} as { __ciSetup?: unknown };
		new Function('window', script)(window);
		assert.deepEqual(window.__ciSetup, setup);
	});
});
