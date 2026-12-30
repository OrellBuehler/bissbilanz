export type AiUnlockCapability = { available: boolean; blockedReason?: string };

/**
 * Whether Today tells the user that an administrator enabled the assistant for them: this device
 * saw the account without access (`no_access`) and now sees it with. `pending` is kept on the
 * device until the note is put away or the chat is opened; a spent budget, a switched-off server
 * or an unknown capability leaves it as it is. Pinned by tests/fixtures/shared/ai-unlock.json.
 */
export function aiUnlock(
	pending: boolean,
	capability: AiUnlockCapability | null | undefined
): { pending: boolean; visible: boolean } {
	const available = capability?.available === true;
	const next = pending || (!available && capability?.blockedReason === 'no_access');
	return { pending: next, visible: next && available };
}
