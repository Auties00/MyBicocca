// A target's whole suite registered as a job registers it (src/cli/suite.ts), on a browser that never starts, so that
// every scenario ends at once as not run: what node:test then reports is what a job of MYBICOCCA_FIXTURE_TARGET has
// (registered.test.ts).
import { targets } from '../../config/matrix.ts';
import type { Site } from '../../site/contract.ts';
import { begin } from '../context.ts';

const target = targets.find((one) => one.id === process.env.MYBICOCCA_FIXTURE_TARGET)!;
begin({
	target,
	screen: target.kind === 'android' ? target.screens[0] : target.kind === 'ios' ? target.screen : undefined,
	site: { versions: {}, errors: [], sourceless: [], left: [] } as unknown as Site,
	results: '.',
	restartsLeft: 0,
	unprevented: new Set(),
	launch: () => Promise.reject(Error('Provisioning failed: no browser here'))
});
await import('../../cli/suite.ts');
