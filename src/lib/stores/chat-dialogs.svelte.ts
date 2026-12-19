export type ChatDialogTarget = { id: string; title: string | null };

let renaming = $state.raw<ChatDialogTarget | null>(null);
let deleting = $state.raw<ChatDialogTarget | null>(null);
let about = $state(false);

/** Which of the chat's dialogs is open: one component renders them, any row or menu asks for one. */
export const chatDialogs = {
	get renaming() {
		return renaming;
	},
	get deleting() {
		return deleting;
	},
	get about() {
		return about;
	},
	askRename(target: ChatDialogTarget) {
		renaming = target;
	},
	askDelete(target: ChatDialogTarget) {
		deleting = target;
	},
	showAbout() {
		about = true;
	},
	closeRename() {
		renaming = null;
	},
	closeDelete() {
		deleting = null;
	},
	closeAbout() {
		about = false;
	}
};
