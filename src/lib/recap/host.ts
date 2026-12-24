import { z } from 'zod';
import { recapInputSchema } from './input';
import type { Recap } from './types';

export type HostMessage =
	| { type: 'ready' }
	| { type: 'close' }
	| { type: 'recap'; year: number; recap: Recap }
	| { type: 'unavailable' }
	| { type: 'failed'; message: string }
	| { type: 'shareItems'; year: number; items: string[] }
	| { type: 'share'; name: string; image: string };

const options = {
	preview: z.boolean().default(false),
	shareItems: z.array(z.string()).nullable().default(null)
};

export const hostPayloadSchema = z.union([
	z.object({
		...options,
		recap: z.custom<Recap>(
			(value) =>
				typeof value === 'object' && value !== null && 'version' in value && 'days' in value
		)
	}),
	z.object({ ...options, input: recapInputSchema })
]);

type HostWindow = Window & {
	webkit?: { messageHandlers?: { recapHost?: { postMessage: (message: string) => void } } };
	RecapAndroid?: { postMessage: (message: string) => void };
	recapHost?: { load: (payload: string) => void };
};

export function postToHost(message: HostMessage): void {
	const host = window as HostWindow;
	const text = JSON.stringify(message);
	if (host.webkit?.messageHandlers?.recapHost)
		host.webkit.messageHandlers.recapHost.postMessage(text);
	else host.RecapAndroid?.postMessage(text);
}

export function onHostPayload(load: (payload: string) => void): () => void {
	const host = window as HostWindow;
	host.recapHost = { load };
	return () => delete host.recapHost;
}

export const asBase64 = (image: Blob): Promise<string> =>
	new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result).split(',')[1]);
		reader.onerror = () => reject(reader.error ?? new Error('The share card could not be read'));
		reader.readAsDataURL(image);
	});
