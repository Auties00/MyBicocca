import type { Account } from '#lib/data/account.ts';
import { careerShortLabels, leadCareer } from '#lib/data/careers.ts';
import { session } from '#lib/data/session.svelte.ts';
import { profilePane } from '#lib/features/profile/pane.svelte.ts';
import { personName } from '#lib/format/names.ts';
import { m } from '#lib/paraglide/messages.js';
import type { AccountModel, ShellAccount } from './account.ts';
import { shellHref } from './nav.ts';

/* Esse3 sends names and programmes in capitals; text already in mixed case is kept as written. */
const shouting = (text: string) => !/\p{Ll}/u.test(text);

/** Under the name: the one career's short name, or how many careers there are. */
function careersLine(account: Account): string {
	const { careers } = account;
	if (careers.length > 1) return m.shell_careers_count({ count: careers.length });
	const lead = leadCareer(careers);
	return lead ? (careerShortLabels(careers).get(lead.id) ?? '') : '';
}

function toAccount(account: Account): ShellAccount {
	return {
		id: account.id,
		name: shouting(account.displayName) ? personName(account.displayName) : account.displayName,
		email: account.username,
		careers: careersLine(account)
	};
}

/** The signed-in accounts from the session, active first, as the shell shows them. Reactive when read in `$derived`. */
export function sessionAccountModel(): AccountModel | undefined {
	const active = session.active;
	if (!active) return undefined;
	return {
		accounts: [active, ...session.accounts.filter((a) => a.id !== active.id)].map(toAccount),
		activeId: active.id,
		switchAccount: (id) => session.switchAccount(id),
		signOut: (id) => session.signOut(id),
		openProfile: () => profilePane.show(),
		// The demo build has the demo account only.
		...(__DEMO__ ? {} : { addAccountHref: shellHref('login') })
	};
}
