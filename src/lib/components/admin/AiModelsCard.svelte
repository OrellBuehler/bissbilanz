<script lang="ts">
	import { onMount } from 'svelte';
	import * as Sentry from '@sentry/sveltekit';
	import { toast } from 'svelte-sonner';
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import { Button, buttonVariants } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import HeaderAction from '$lib/components/ledger/HeaderAction.svelte';
	import LoadFailed from './LoadFailed.svelte';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Plus from '@lucide/svelte/icons/plus';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import * as m from '$lib/paraglide/messages';
	import {
		AdminRequestError,
		createAiModel,
		deleteAiModel,
		fetchAiModels,
		isUnexpectedFailure,
		refreshAiModel,
		runOptimistic,
		updateAiModel,
		type AdminAiModel,
		type AdminAiModels
	} from './admin-api';
	import { formatPrice, formatTokens, parsePriceInput } from './format';

	const PRICE_FIELDS = [
		['inputUsdPerMtok', () => m.admin_models_price_input()],
		['outputUsdPerMtok', () => m.admin_models_price_output()],
		['cacheReadUsdPerMtok', () => m.admin_models_price_cache_read()],
		['cacheWriteUsdPerMtok', () => m.admin_models_price_cache_write()]
	] as const;
	type PriceField = (typeof PRICE_FIELDS)[number][0];

	/** A model was added, changed or deleted: the model lists offer other models now. */
	let { onChange }: { onChange?: () => void } = $props();

	let catalog = $state<AdminAiModels | null>(null);
	let failed = $state(false);
	let busy = $state<string | null>(null);
	let slug = $state('');
	let editing = $state<string | null>(null);
	let prices = $state<Record<PriceField, string>>({
		inputUsdPerMtok: '',
		outputUsdPerMtok: '',
		cacheReadUsdPerMtok: '',
		cacheWriteUsdPerMtok: ''
	});
	let deleting = $state<AdminAiModel | null>(null);

	async function load() {
		failed = false;
		try {
			catalog = await fetchAiModels();
		} catch (error) {
			failed = true;
			if (isUnexpectedFailure(error)) Sentry.captureException(error);
		}
	}

	/** Reloads quietly, after the default list changed. */
	export async function refreshCatalog() {
		try {
			catalog = await fetchAiModels();
		} catch (error) {
			if (isUnexpectedFailure(error)) Sentry.captureException(error);
		}
	}

	onMount(load);

	function reportFailure(error: unknown) {
		if (isUnexpectedFailure(error)) Sentry.captureException(error);
		const reason = error instanceof AdminRequestError ? error.message : m.admin_save_failed();
		toast.error(m.admin_models_failed({ reason }));
	}

	function replace(model: AdminAiModel) {
		if (!catalog) return;
		catalog.models = catalog.models.map((entry) => (entry.id === model.id ? model : entry));
	}

	async function run(key: string, action: () => Promise<void>) {
		if (busy) return;
		busy = key;
		try {
			await action();
			onChange?.();
		} catch (error) {
			reportFailure(error);
		} finally {
			busy = null;
		}
	}

	function add(event: SubmitEvent) {
		event.preventDefault();
		const value = slug.trim();
		if (!value) return;
		void run('add', async () => {
			const model = await createAiModel(value);
			if (catalog) catalog.models = [...catalog.models, model];
			slug = '';
			toast.success(m.admin_models_added(), { duration: 1500 });
		});
	}

	function setEnabled(model: AdminAiModel, enabled: boolean) {
		void run(model.id, async () => {
			const updated = await runOptimistic({
				apply: () => (model.enabled = enabled),
				rollback: () => (model.enabled = !enabled),
				request: () => updateAiModel({ id: model.id, enabled })
			});
			replace(updated);
			toast.success(m.admin_saved(), { duration: 1500 });
		});
	}

	function refresh(model: AdminAiModel) {
		void run(model.id, async () => {
			replace(await refreshAiModel(model.id));
			toast.success(m.admin_models_refreshed(), { duration: 1500 });
		});
	}

	function startEditing(model: AdminAiModel) {
		if (editing === model.id) {
			editing = null;
			return;
		}
		editing = model.id;
		for (const [field] of PRICE_FIELDS) prices[field] = String(model[field]);
	}

	function savePrices(event: SubmitEvent, model: AdminAiModel) {
		event.preventDefault();
		const parsed = PRICE_FIELDS.map(([field]) => [field, parsePriceInput(prices[field])] as const);
		if (parsed.some(([, value]) => value === null)) {
			toast.error(m.admin_models_invalid_price());
			return;
		}
		void run(model.id, async () => {
			replace(await updateAiModel({ id: model.id, ...Object.fromEntries(parsed) }));
			editing = null;
			toast.success(m.admin_saved(), { duration: 1500 });
		});
	}

	function confirmDelete() {
		const model = deleting;
		deleting = null;
		if (!model) return;
		void run(model.id, async () => {
			await deleteAiModel(model.id);
			if (catalog) catalog.models = catalog.models.filter((entry) => entry.id !== model.id);
			toast.success(m.admin_models_deleted(), { duration: 1500 });
		});
	}
</script>

<!-- The OpenRouter model catalog as a Ledger group: add by id, one ledger block per model. -->
<section
	class="flex flex-col"
	data-testid="admin-ai-models-card"
	aria-labelledby="admin-models-heading"
>
	<SectionHeader
		id="admin-models-heading"
		title={m.admin_models_title()}
		total={catalog?.models.length}
	/>
	<p class="type-label pt-3 text-ink-secondary">{m.admin_models_description()}</p>
	{#if failed}
		<LoadFailed onRetry={load} />
	{:else if !catalog}
		<p class="type-label py-6 text-ink-secondary" role="status">{m.favorites_loading()}</p>
	{:else}
		{#if !catalog.openRouterConfigured}
			<p class="type-label pt-3 font-medium text-destructive" role="alert">
				{m.admin_models_key_missing()}
			</p>
		{/if}

		<form class="flex flex-col gap-2 pt-5 pb-2" onsubmit={add}>
			<Label for="admin-ai-model-slug" class="type-label font-medium text-ink">
				{m.admin_models_slug()}
			</Label>
			<div class="flex gap-2">
				<Input
					id="admin-ai-model-slug"
					bind:value={slug}
					placeholder={m.admin_models_slug_placeholder()}
					autocomplete="off"
					autocapitalize="off"
					spellcheck={false}
					class="min-w-0 flex-1 font-mono text-sm"
					disabled={busy !== null}
				/>
				<Button type="submit" disabled={busy !== null || !slug.trim()}>
					<Plus />
					<span class="hidden sm:inline">{m.admin_models_add()}</span>
					<span class="sr-only sm:hidden">{m.admin_models_add()}</span>
				</Button>
			</div>
		</form>

		{#if catalog.models.length === 0}
			<p class="type-label py-4 text-ink-secondary">{m.admin_models_empty()}</p>
		{:else}
			<ul class="flex flex-col" data-testid="admin-ai-models">
				{#each catalog.models as model (model.id)}
					<li class="flex flex-col gap-1.5 border-b border-hairline py-3.5">
						<div class="flex items-start justify-between gap-3">
							<div class="flex min-w-0 flex-col gap-0.5">
								<p class="type-body font-semibold break-words text-ink">{model.label}</p>
								<p class="type-meta break-all text-ink-secondary">{model.providerModel}</p>
							</div>
							<Switch
								checked={model.enabled}
								disabled={busy !== null}
								aria-label={m.admin_models_enable({ model: model.label })}
								onCheckedChange={(checked) => setEnabled(model, checked)}
							/>
						</div>
						<p class="type-label text-ink-secondary">
							{[
								model.isDefault ? m.admin_models_default() : null,
								model.supportsImages ? m.admin_models_photos() : m.admin_models_no_photos(),
								model.supportsReasoning ? m.admin_models_reasoning() : null,
								model.pricesOverridden ? m.admin_models_manual_prices() : null,
								m.admin_models_in_use({ count: model.usedBy })
							]
								.filter(Boolean)
								.join(' · ')}
						</p>
						<p class="type-meta flex flex-wrap gap-x-3 gap-y-0.5 text-ink-secondary">
							<span>
								{m.admin_user_model_price({
									input: formatPrice(model.inputUsdPerMtok),
									output: formatPrice(model.outputUsdPerMtok)
								})}
							</span>
							{#if model.longPrompt}
								<span>
									{m.admin_models_long_prompt({
										tokens: formatTokens(model.longPrompt.aboveTokens),
										input: formatPrice(model.longPrompt.inputUsdPerMtok),
										output: formatPrice(model.longPrompt.outputUsdPerMtok)
									})}
								</span>
							{/if}
							<span>{m.admin_models_context({ tokens: formatTokens(model.contextLength) })}</span>
						</p>
						<div class="-mr-2.5 flex justify-end">
							<HeaderAction
								label={m.admin_models_refresh()}
								tone="secondary"
								disabled={busy !== null}
								onclick={() => refresh(model)}
							>
								<RefreshCw class={busy === model.id ? 'size-5 animate-spin' : 'size-5'} />
							</HeaderAction>
							<HeaderAction
								label={m.admin_models_edit_prices()}
								icon={Pencil}
								tone="secondary"
								disabled={busy !== null}
								aria-expanded={editing === model.id}
								onclick={() => startEditing(model)}
							/>
							<HeaderAction
								label={m.admin_models_delete()}
								icon={Trash2}
								tone="secondary"
								class="hover:text-destructive"
								disabled={busy !== null || model.usedBy > 0 || model.isDefault}
								onclick={() => (deleting = model)}
							/>
						</div>
						{#if editing === model.id}
							<form class="flex flex-col" onsubmit={(event) => savePrices(event, model)}>
								<SectionHeader title={m.admin_models_edit_prices()} level={3}>
									{#snippet trailing()}
										<span class="type-label text-ink-secondary">{m.admin_models_prices_unit()}</span
										>
									{/snippet}
								</SectionHeader>
								<div class="grid gap-x-8 sm:grid-cols-2">
									{#each PRICE_FIELDS as [field, label] (field)}
										<div
											class="flex min-h-14 items-center justify-between gap-3 border-b border-hairline py-1.5"
										>
											<Label for="{model.id}-{field}" class="type-body-dense font-normal text-ink"
												>{label()}</Label
											>
											<Input
												id="{model.id}-{field}"
												bind:value={prices[field]}
												inputmode="decimal"
												autocomplete="off"
												class="num h-10 w-28 px-3 text-right text-[0.9375rem]"
											/>
										</div>
									{/each}
								</div>
								<div class="flex justify-end gap-2 pt-3">
									<Button variant="outline" size="sm" onclick={() => (editing = null)}>
										{m.cancel()}
									</Button>
									<Button type="submit" size="sm" disabled={busy !== null}>
										{m.admin_models_save_prices()}
									</Button>
								</div>
							</form>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	{/if}
</section>

<AlertDialog.Root open={deleting !== null} onOpenChange={(open) => !open && (deleting = null)}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title class="text-left">{m.admin_models_delete()}</AlertDialog.Title>
			<AlertDialog.Description>
				{m.admin_models_delete_confirm({ model: deleting?.label ?? '' })}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action
				class={buttonVariants({ variant: 'destructive' })}
				onclick={confirmDelete}
			>
				{m.admin_models_delete()}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
