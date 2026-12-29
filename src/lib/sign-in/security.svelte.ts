import { authRequest, type AuthResult } from '$lib/sign-in/client';

export type Identity = {
	id: string;
	provider: string;
	email: string | null;
	createdAt: string | null;
};

export type PasskeySummary = {
	id: string;
	name: string;
	synced: boolean;
	createdAt: string;
	lastUsedAt: string | null;
};

export type ConfirmationMethod = 'password' | 'code' | 'passkey';

export type SecurityStatus = {
	localAccounts: boolean;
	username: string | null;
	passkeysAvailable: boolean;
	passkeys: PasskeySummary[];
	secondFactor: { enabled: boolean; recoveryCodesLeft: number };
	confirmation: { required: boolean; methods: ConfirmationMethod[] };
};

type Identities = { identities: Identity[]; available: string[] };

/** What the security page shows, and the "is it you?" step in front of its changes. */
export class SecuritySettings {
	status = $state<SecurityStatus | null>(null);
	identities = $state<Identity[]>([]);
	/** Providers this server offers. */
	available = $state<string[]>([]);
	failed = $state(false);
	/** Set while the confirmation dialog is open. */
	answer = $state<((confirmed: boolean) => void) | null>(null);

	/** The provider and password identities that can sign in at this server today. */
	usableIdentities = $derived(
		this.identities.filter(({ provider }) =>
			provider === 'local' ? this.status?.localAccounts : this.available.includes(provider)
		)
	);

	async load() {
		const [status, identities] = await Promise.all([
			authRequest<SecurityStatus>('GET', 'security'),
			authRequest<Identities>('GET', 'identities')
		]);
		this.failed = !status.ok || !identities.ok;
		if (status.ok) this.status = status.data;
		if (identities.ok) {
			this.identities = identities.data.identities;
			this.available = identities.data.available;
		}
	}

	/** Whether something else is left to sign in with once this identity is gone. */
	canRemove(identity: Identity): boolean {
		return this.usableIdentities.some(({ id }) => id !== identity.id);
	}

	#ask(): Promise<boolean> {
		return new Promise((resolve) => {
			this.answer = (confirmed) => {
				this.answer = null;
				resolve(confirmed);
			};
		});
	}

	/** Makes sure the server will take a change now; false when the person backed out. */
	async confirm(): Promise<boolean> {
		await this.load();
		return this.status?.confirmation.required ? this.#ask() : true;
	}

	/** A change without a form of its own: asks for confirmation only when the server wants it. */
	async change<T>(method: 'POST' | 'DELETE', path: string, body?: unknown): Promise<AuthResult<T>> {
		const result = await authRequest<T>(method, path, body);
		if (result.ok || result.failure !== 'confirmation_required') return result;
		if (!(await this.#ask())) return { ok: false, failure: 'cancelled' };
		return authRequest<T>(method, path, body);
	}
}
