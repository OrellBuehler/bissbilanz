<script lang="ts">
	import { onMount } from 'svelte';
	import * as Sentry from '@sentry/sveltekit';
	import { toast } from 'svelte-sonner';
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import * as Card from '$lib/components/ui/card/index.js';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { Button, buttonVariants } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import Image from '@lucide/svelte/icons/image';
	import ImageOff from '@lucide/svelte/icons/image-off';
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

<Card.Root data-testid="admin-ai-models-card">
	<Card.Header>
		<Card.Title>{m.admin_models_title()}</Card.Title>
		<Card.Description>{m.admin_models_description()}</Card.Description>
	</Card.Header>
	<Card.Content class="space-y-4">
		{#if failed}
			<div class="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
				<CircleAlert class="size-4 text-destructive" />
				<span>{m.admin_load_failed()}</span>
				<Button variant="outline" size="sm" onclick={load}>
					<RefreshCw class="size-4" />
					{m.admin_retry()}
				</Button>
			</div>
		{:else if !catalog}
			<Skeleton class="h-24 w-full" />
		{:else}
			{#if !catalog.openRouterConfigured}
				<p class="flex items-start gap-2 text-sm text-destructive">
					<CircleAlert class="mt-0.5 size-4 shrink-0" />
					{m.admin_models_key_missing()}
				</p>
			{/if}

			<form class="flex flex-col gap-2 sm:flex-row sm:items-end" onsubmit={add}>
				<div class="min-w-0 flex-1 space-y-1">
					<Label for="admin-ai-model-slug" class="text-xs">{m.admin_models_slug()}</Label>
					<Input
						id="admin-ai-model-slug"
						bind:value={slug}
						placeholder={m.admin_models_slug_placeholder()}
						autocomplete="off"
						autocapitalize="off"
						spellcheck={false}
						class="font-mono text-sm"
						disabled={busy !== null}
					/>
				</div>
				<Button type="submit" disabled={busy !== null || !slug.trim()}>
					<Plus class="size-4" />
					{m.admin_models_add()}
				</Button>
			</form>

			{#if catalog.models.length === 0}
				<p class="text-muted-foreground py-4 text-center text-sm">{m.admin_models_empty()}</p>
			{:else}
				<ul class="divide-y rounded-xl border" data-testid="admin-ai-models">
					{#each catalog.models as model (model.id)}
						<li class="space-y-2 px-3 py-3 text-sm">
							<div class="flex items-start justify-between gap-3">
								<div class="min-w-0 space-y-1">
									<div class="font-medium break-words">{model.label}</div>
									<div class="text-muted-foreground font-mono text-xs break-all">
										{model.providerModel}
									</div>
								</div>
								<Switch
									checked={model.enabled}
									disabled={busy !== null}
									aria-label={m.admin_models_enable({ model: model.label })}
									onCheckedChange={(checked) => setEnabled(model, checked)}
								/>
							</div>
							<div class="flex flex-wrap gap-1">
								{#if model.isDefault}
									<Badge variant="outline">{m.admin_models_default()}</Badge>
								{/if}
								<Badge variant="secondary">
									{#if model.supportsImages}
										<Image />
										{m.admin_models_photos()}
									{:else}
										<ImageOff />
										{m.admin_models_no_photos()}
									{/if}
								</Badge>
								{#if model.supportsReasoning}
									<Badge variant="secondary">{m.admin_models_reasoning()}</Badge>
								{/if}
								{#if model.pricesOverridden}
									<Badge variant="outline">{m.admin_models_manual_prices()}</Badge>
								{/if}
							</div>
							<div class="text-muted-foreground flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
								<span class="tabular-nums">
									{m.admin_user_model_price({
										input: formatPrice(model.inputUsdPerMtok),
										output: formatPrice(model.outputUsdPerMtok)
									})}
								</span>
								{#if model.longPrompt}
									<span class="tabular-nums">
										{m.admin_models_long_prompt({
											tokens: formatTokens(model.longPrompt.aboveTokens),
											input: formatPrice(model.longPrompt.inputUsdPerMtok),
											output: formatPrice(model.longPrompt.outputUsdPerMtok)
										})}
									</span>
								{/if}
								<span class="tabular-nums">
									{m.admin_models_context({ tokens: formatTokens(model.contextLength) })}
								</span>
								<span>{m.admin_models_in_use({ count: model.usedBy })}</span>
							</div>
							<div class="flex justify-end gap-1">
								<Button
									variant="ghost"
									size="icon"
									disabled={busy !== null}
									aria-label={m.admin_models_refresh()}
									title={m.admin_models_refresh()}
									onclick={() => refresh(model)}
								>
									<RefreshCw class={busy === model.id ? 'size-4 animate-spin' : 'size-4'} />
								</Button>
								<Button
									variant="ghost"
									size="icon"
									disabled={busy !== null}
									aria-label={m.admin_models_edit_prices()}
									title={m.admin_models_edit_prices()}
									aria-expanded={editing === model.id}
									onclick={() => startEditing(model)}
								>
									<Pencil class="size-4" />
								</Button>
								<Button
									variant="ghost"
									size="icon"
									disabled={busy !== null || model.usedBy > 0 || model.isDefault}
									aria-label={m.admin_models_delete()}
									title={m.admin_models_delete()}
									onclick={() => (deleting = model)}
								>
									<Trash2 class="size-4" />
								</Button>
							</div>
							{#if editing === model.id}
								<form
									class="space-y-3 rounded-lg border p-3"
									onsubmit={(event) => savePrices(event, model)}
								>
									<p class="text-muted-foreground text-xs">{m.admin_models_prices_unit()}</p>
									<div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
										{#each PRICE_FIELDS as [field, label] (field)}
											<div class="space-y-1">
												<Label for="{model.id}-{field}" class="text-xs">{label()}</Label>
												<Input
													id="{model.id}-{field}"
													bind:value={prices[field]}
													inputmode="decimal"
													autocomplete="off"
													class="h-8 text-sm tabular-nums"
												/>
											</div>
										{/each}
									</div>
									<div class="flex justify-end gap-2">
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
	</Card.Content>
</Card.Root>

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
