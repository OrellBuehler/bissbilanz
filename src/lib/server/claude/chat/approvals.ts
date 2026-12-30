import { eq } from 'drizzle-orm';
import { getDB } from '../../db';
import { userPreferences } from '../../schema';

// The kinds of calls that wait for a confirmation card until the user lets
// them run without one. A call can need several (policy.ts).
export const CHAT_APPROVAL_KINDS = [
	'diaryDeletes',
	'libraryDeletes',
	'libraryChanges',
	'bulkChanges',
	'preferences'
] as const;

export type ChatApprovalKind = (typeof CHAT_APPROVAL_KINDS)[number];

/** What runs without a card; `all` also covers kinds added later. */
export type ChatApprovals = Record<ChatApprovalKind | 'all', boolean>;

export const NO_CHAT_APPROVALS: ChatApprovals = {
	all: false,
	diaryDeletes: false,
	libraryDeletes: false,
	libraryChanges: false,
	bulkChanges: false,
	preferences: false
};

const columns = {
	all: userPreferences.chatAutoApproveAll,
	diaryDeletes: userPreferences.chatAutoApproveDiaryDeletes,
	libraryDeletes: userPreferences.chatAutoApproveLibraryDeletes,
	libraryChanges: userPreferences.chatAutoApproveLibraryChanges,
	bulkChanges: userPreferences.chatAutoApproveBulkChanges,
	preferences: userPreferences.chatAutoApprovePreferences
};

/** Read for every call that would ask, so a changed setting counts at once, also in a running answer. */
export async function loadChatApprovals(userId: string): Promise<ChatApprovals> {
	const [row] = await getDB()
		.select(columns)
		.from(userPreferences)
		.where(eq(userPreferences.userId, userId));
	return { ...NO_CHAT_APPROVALS, ...row };
}

export const isPreApproved = (approvals: ChatApprovals, needed: ChatApprovalKind[]): boolean =>
	approvals.all || needed.every((kind) => approvals[kind]);

const KIND_TEXT: Record<ChatApprovalKind, string> = {
	diaryDeletes: 'deleting diary records',
	libraryDeletes: 'deleting or merging foods, recipes, supplements, reminders and meal types',
	libraryChanges: 'changing foods, recipes and supplements',
	bulkChanges: 'copying a day and more than 10 changes per answer',
	preferences: 'replacing preferences'
};

/** The line of the turn's context that says which calls run without a card; null when all ask. */
export function approvalsContext(approvals: ChatApprovals): string | null {
	const what = approvals.all
		? 'every tool'
		: CHAT_APPROVAL_KINDS.filter((kind) => approvals[kind])
				.map((kind) => KIND_TEXT[kind])
				.join('; ');
	return what
		? `No confirmation card: the user turned it off for ${what}. They run at once, whatever the tools say, so call them only for what the user clearly asked for.`
		: null;
}
