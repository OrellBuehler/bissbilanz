import { ChatLimits, ChatPartType, type ChatMessage } from './types';

const PREVIEW_CHUNK = 0x8000;

export type ComposerPhoto = { id: string; file: File; preview: string };

/** The photos a conversation already holds (docs/ai-chat.md §11 allows 20). */
export const conversationPhotoCount = (messages: readonly ChatMessage[]): number =>
	messages.reduce(
		(total, message) =>
			total + message.parts.filter((part) => part.type === ChatPartType.image).length,
		0
	);

/** How many more photos fit into the message being written, given the chat's own. */
export const photoCapacity = (inMessage: number, inConversation: number): number =>
	Math.max(
		0,
		Math.min(
			ChatLimits.maxPhotosPerMessage - inMessage,
			ChatLimits.maxPhotosPerConversation - inConversation
		)
	);

/** Picks the files that fit and are images; the rest are reported as not accepted. */
export function acceptPhotoFiles(
	files: readonly File[],
	capacity: number
): { accepted: File[]; skipped: number } {
	const images = files.filter((file) => file.type.startsWith('image/'));
	const accepted = images.slice(0, capacity);
	return { accepted, skipped: files.length - accepted.length };
}

export function pastedImages(data: DataTransfer | null): File[] {
	const images = Array.from(data?.files ?? []).filter((file) => file.type.startsWith('image/'));
	const html = data?.getData('text/html');
	if (images.length === 0 || !html) return images;
	const copiedText = new DOMParser().parseFromString(html, 'text/html').body.textContent.trim();
	return copiedText === '' ? images : [];
}

/** A data URL for a thumbnail: the page's CSP has no blob: for images. */
export async function readPreview(file: File): Promise<string> {
	const bytes = new Uint8Array(await file.arrayBuffer());
	let binary = '';
	for (let start = 0; start < bytes.length; start += PREVIEW_CHUNK) {
		binary += String.fromCharCode(...bytes.subarray(start, start + PREVIEW_CHUNK));
	}
	return `data:${file.type};base64,${btoa(binary)}`;
}
