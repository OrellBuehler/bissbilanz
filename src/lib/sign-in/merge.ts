/** Which account's value counts where both have one: the one signed in, or the other. */
export const mergePreferences = ['this', 'other'] as const;
export type MergePreference = (typeof mergePreferences)[number];

export type AccountSummary = {
	email: string | null;
	name: string | null;
	username: string | null;
	providers: string[];
	loggedDays: number;
	lastDay: string | null;
	foods: number;
	recipes: number;
};

/** A merge the person has started by signing in to their other account. */
export type PendingMerge =
	| { provider: string; needsCode: true }
	| {
			provider: string;
			needsCode: false;
			/** The account signed in, which stays. */
			account: AccountSummary;
			/** The other one, which moves into it. */
			other: AccountSummary;
			suggested: MergePreference;
			/** The other account's two-factor sign-in will be asked for from now on. */
			takesSecondFactor: boolean;
			/** The other account's username and password stop working. */
			dropsUsername: boolean;
	  };
