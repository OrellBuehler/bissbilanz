import type { User, Session } from '$lib/server/db';

declare global {
	/** Versioned URL prefix of the self-hosted Tesseract assets (set by Vite). */
	const __OCR_ASSET_BASE__: string;

	namespace App {
		interface Locals {
			user?: User;
			session?: Session;
			/** Scopes of the bearer token that authenticated this request; unset for cookie sessions. */
			tokenScopes?: string[];
			/** Token family of that bearer token, used to skip the device that made a change. */
			tokenFamilyId?: string;
		}
	}
}

export {};
