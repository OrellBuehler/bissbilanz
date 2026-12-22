import * as Sentry from '@sentry/sveltekit';
import { ClaudeApiError, ClaudeGateError, type ClaudeApiErrorKind } from './errors';
import { modelSupport, usableModels } from './models';
import { providerOf } from './providers';

export const PROVIDER_PAUSE_MS = 10 * 60_000;
export const MODEL_PAUSE_MS = 60_000;

// Failures of the model or its provider, not of the request: another model can still answer.
const UNAVAILABLE = new Set<ClaudeApiErrorKind>([
	'credits_exhausted',
	'rate_limited',
	'server',
	'timeout',
	'connection',
	'no_provider',
	'auth'
]);

const isUnavailable = (error: unknown): error is ClaudeApiError =>
	error instanceof ClaudeApiError &&
	(UNAVAILABLE.has(error.kind) || error.status === 404 || error.topic === 'images_unsupported');

// No credit or a rejected key stops every model of the provider.
const stopsProvider = (error: ClaudeApiError): boolean =>
	error.kind === 'credits_exhausted' || (error.kind === 'auth' && error.status === 401);

// A fallback can be dearer than the first choice, or refuse a request the first one takes.
const isUnfit = (error: unknown): boolean =>
	error instanceof ClaudeGateError
		? error.code !== 'disabled' && error.code !== 'no_access'
		: error instanceof ClaudeApiError && error.topic !== 'refusal';

// Per process and lost on a restart: a pause only spares calls that would fail again.
const pausedUntil = new Map<string, number>();

function pause(model: string, error: ClaudeApiError, now: number) {
	if (error.topic === 'images_unsupported') return;
	if (stopsProvider(error)) pausedUntil.set(providerOf(model), now + PROVIDER_PAUSE_MS);
	else {
		const asked = Math.min(error.retryAfterMs ?? 0, PROVIDER_PAUSE_MS);
		pausedUntil.set(model, now + Math.max(asked, MODEL_PAUSE_MS));
	}
}

const isPaused = (model: string, now: number): boolean =>
	[model, providerOf(model)].some((key) => (pausedUntil.get(key) ?? 0) > now);

export const resetPausesForTests = () => pausedUntil.clear();

/**
 * The usable models of a list in the order to try them: as the admin set it, the ones that failed
 * a moment ago last. With photos, only models that read them, unless none does.
 */
export function modelOrder(list: string[], photos: boolean, now = Date.now()): string[] {
	const usable = usableModels(list);
	const reading = photos ? usable.filter((model) => modelSupport(model).images) : usable;
	const models = reading.length > 0 ? reading : usable;
	return [
		...models.filter((model) => !isPaused(model, now)),
		...models.filter((model) => isPaused(model, now))
	];
}

/**
 * The models one run may use, one at a time. It moves on when the current model or its provider
 * cannot answer, never back and never outside the list.
 */
export class ModelRoute {
	private readonly models: string[];
	private readonly first: string;
	private failures: unknown[] = [];
	private answered = false;

	constructor(
		list: string[],
		private readonly options: { feature: string; photos: boolean }
	) {
		this.models = modelOrder(list, options.photos);
		if (this.models.length === 0) throw new ClaudeGateError('not_configured');
		this.first = usableModels(list)[0]!;
	}

	get model(): string {
		return this.models[0]!;
	}

	/** Whether next(error) has a model to move to. */
	hasNext(error: unknown): boolean {
		return this.movesOn(error) && this.remaining(error).length > 0;
	}

	/** The current model answered: from here on its own errors count, not those of the ones before. */
	succeeded(): void {
		this.failures = [];
		this.answered = true;
	}

	/** Moves to the next model after error on the current one; throws when there is none or it would not help. */
	next(error: unknown): string {
		if (!this.movesOn(error)) throw error;
		if (isUnavailable(error)) pause(this.model, error, Date.now());
		this.failures.push(error);
		const from = this.model;
		this.models.splice(0, this.models.length, ...this.remaining(error));
		if (this.models.length === 0) {
			this.models.push(from);
			throw (
				this.failures.find((failure) => failure instanceof ClaudeApiError && failure.retryable) ??
				this.failures[0]
			);
		}
		this.answered = false;
		Sentry.logger.info('Claude model switched', {
			feature: this.options.feature,
			from,
			to: this.model,
			reason:
				error instanceof ClaudeApiError
					? error.kind
					: error instanceof ClaudeGateError
						? error.code
						: ''
		});
		return this.model;
	}

	private movesOn(error: unknown): boolean {
		if (isUnavailable(error)) return true;
		return !this.answered && this.model !== this.first && isUnfit(error);
	}

	private remaining(error: unknown): string[] {
		const rest = this.models.slice(1);
		return error instanceof ClaudeApiError && stopsProvider(error)
			? rest.filter((model) => providerOf(model) !== providerOf(this.model))
			: rest;
	}
}
