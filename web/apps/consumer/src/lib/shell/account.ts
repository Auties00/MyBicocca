import type { Href } from '#lib/ui/types.ts';

export interface ShellAccount {
	id: string;
	name: string;
	email: string;
	photo?: string;
	/** What the account card says under the name: the career, or how many there are. */
	careers: string;
}

/** What the shell needs to show and change the signed-in accounts. */
export interface AccountModel {
	/** Active account first. */
	accounts: readonly ShellAccount[];
	activeId: string;
	switchAccount(accountId: string): Promise<void>;
	signOut(accountId: string): Promise<void>;
	/** Opens the active account's Profile. */
	openProfile(): void;
	/** Where "Add another account" goes; absent where no other account can be added. */
	addAccountHref?: Href;
}
