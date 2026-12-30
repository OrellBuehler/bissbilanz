import { describe, expect, it } from 'vitest';
import { chatDialogs } from '$lib/stores/chat-dialogs.svelte';

describe('chatDialogs', () => {
	it('opens and closes the rename dialog for one chat', () => {
		expect(chatDialogs.renaming).toBeNull();
		chatDialogs.askRename({ id: 'a', title: 'Lunch' });
		expect(chatDialogs.renaming).toEqual({ id: 'a', title: 'Lunch' });
		chatDialogs.closeRename();
		expect(chatDialogs.renaming).toBeNull();
	});

	it('opens and closes the delete confirmation for one chat', () => {
		chatDialogs.askDelete({ id: 'b', title: null });
		expect(chatDialogs.deleting).toEqual({ id: 'b', title: null });
		chatDialogs.closeDelete();
		expect(chatDialogs.deleting).toBeNull();
	});

	it('opens and closes the about dialog', () => {
		expect(chatDialogs.about).toBe(false);
		chatDialogs.showAbout();
		expect(chatDialogs.about).toBe(true);
		chatDialogs.closeAbout();
		expect(chatDialogs.about).toBe(false);
	});

	it('opens and closes the approvals dialog', () => {
		expect(chatDialogs.approvals).toBe(false);
		chatDialogs.showApprovals();
		expect(chatDialogs.approvals).toBe(true);
		chatDialogs.closeApprovals();
		expect(chatDialogs.approvals).toBe(false);
	});
});
