import * as m from '$lib/paraglide/messages';

const KIND_KEYS = [
	'chatAutoApproveDiaryDeletes',
	'chatAutoApproveLibraryDeletes',
	'chatAutoApproveLibraryChanges',
	'chatAutoApproveBulkChanges',
	'chatAutoApprovePreferences'
] as const;

export type ApprovalKey = 'chatAutoApproveAll' | (typeof KIND_KEYS)[number];

type ApprovalPrefs = Partial<Record<ApprovalKey, boolean>> | null | undefined;

type ChatGate =
	{ available: boolean; chat?: { available: boolean; blockedReason?: string } } | null | undefined;

/** The kinds of actions a confirmation card asks about, each with its own switch. */
export const approvalKinds = () => [
	{
		key: KIND_KEYS[0],
		label: m.chat_web_approvals_diary_deletes(),
		hint: m.chat_web_approvals_diary_deletes_hint()
	},
	{
		key: KIND_KEYS[1],
		label: m.chat_web_approvals_library_deletes(),
		hint: m.chat_web_approvals_library_deletes_hint()
	},
	{
		key: KIND_KEYS[2],
		label: m.chat_web_approvals_library_changes(),
		hint: m.chat_web_approvals_library_changes_hint()
	},
	{
		key: KIND_KEYS[3],
		label: m.chat_web_approvals_bulk_changes(),
		hint: m.chat_web_approvals_bulk_changes_hint()
	},
	{
		key: KIND_KEYS[4],
		label: m.chat_web_approvals_preferences(),
		hint: m.chat_web_approvals_preferences_hint()
	}
];

export function approvalStatusText(prefs: ApprovalPrefs): string {
	if (prefs?.chatAutoApproveAll) return m.chat_web_approvals_status_all();
	const count = KIND_KEYS.filter((key) => prefs?.[key]).length;
	return count === 0
		? m.chat_web_approvals_status_ask()
		: m.chat_web_approvals_status_some({ count, total: KIND_KEYS.length });
}

/** Whether this account can use the chat at all; a spent budget or a pause passes. */
export function chatPossible(claude: ChatGate): boolean {
	if (!claude?.chat) return claude?.available === true;
	return (
		claude.chat.available ||
		(claude.chat.blockedReason !== 'no_access' && claude.chat.blockedReason !== 'not_configured')
	);
}
