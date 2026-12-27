<script lang="ts">
	import * as Sentry from '@sentry/sveltekit';
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import NumberInput from '$lib/components/shared/NumberInput.svelte';
	import FieldRow from '$lib/components/ledger/FieldRow.svelte';
	import ChoiceRow from '$lib/components/ledger/ChoiceRow.svelte';
	import FormField from '$lib/components/ledger/FormField.svelte';
	import { DEPARTMENTS } from '$lib/meal-plan/food-groups.generated';
	import { knownCategory, nameKey, orderBrand } from '$lib/meal-plan/food-match';
	import { shoppingService, type ShoppingItemPatch } from '$lib/services/shopping-service.svelte';
	import { categoryTitle } from '$lib/utils/meal-plan-view';
	import type { DexieShoppingItem } from '$lib/db/types';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		open: boolean;
		item: DexieShoppingItem | null;
	};

	let { open = $bindable(false), item }: Props = $props();

	let name = $state('');
	let unit = $state<'g' | 'ml' | 'count'>('count');
	let quantity = $state<number | null>(null);
	let department = $state('other');
	let brand = $state('');

	let wasOpen = false;
	$effect.pre(() => {
		const isOpen = open;
		if (isOpen === wasOpen) return;
		wasOpen = isOpen;
		if (!isOpen) return;
		untrack(() => {
			if (!item) return;
			name = item.name;
			unit = item.unit ?? 'count';
			quantity = item.unit ? item.amount : item.count;
			const ordered = orderBrand(item.category);
			department = ordered ? 'order' : knownCategory(item.category);
			brand = ordered ?? '';
		});
	});

	const category = $derived(
		department === 'order' ? `order:${brand.trim().toLowerCase()}` : department
	);
	const valid = $derived(name.trim() !== '' && (department !== 'order' || brand.trim() !== ''));

	const departments = $derived([
		...DEPARTMENTS.map((value) => ({ value: value as string, label: categoryTitle(value) })),
		{ value: 'order', label: m.shopping_order_option() }
	]);
	const units = [
		{ value: 'count', label: m.shopping_unit_count() },
		{ value: 'g', label: 'g' },
		{ value: 'ml', label: 'ml' }
	];

	/** Only what was changed, so what the plan computed stays as it was. */
	function changes(current: DexieShoppingItem): ShoppingItemPatch {
		const patch: ShoppingItemPatch = {};
		if (name.trim() !== current.name) patch.name = name.trim();
		if (category !== current.category) patch.category = category;
		const was = current.unit ? current.amount : current.count;
		if (unit !== (current.unit ?? 'count') || quantity !== was) {
			const value = quantity && quantity > 0 ? quantity : null;
			Object.assign(
				patch,
				unit === 'count'
					? { unit: null, amount: null, count: value }
					: { unit, amount: value, count: null }
			);
		}
		return patch;
	}

	async function save() {
		if (!item || !valid) return;
		const current = item;
		const patch = changes(current);
		open = false;
		if (Object.keys(patch).length === 0) return;
		try {
			await shoppingService.update(current.id, patch);
			const taught = {
				...(current.fromPlan && patch.name ? { name: patch.name } : {}),
				...(patch.category ? { category: patch.category } : {})
			};
			if (Object.keys(taught).length > 0) {
				await shoppingService.setPref(nameKey(current.key), taught);
			}
		} catch (err) {
			Sentry.captureException(err, { extra: { context: 'ShoppingItemDialog.save' } });
			toast.error(m.sync_error_item({ reason: String(err) }));
		}
	}
</script>

{#snippet footer()}
	<Button size="lg" class="w-full" disabled={!valid} onclick={save}>{m.shopping_save()}</Button>
{/snippet}

<ResponsiveModal bind:open title={m.shopping_edit_title()} width="narrow" {footer}>
	<div class="flex flex-col gap-4">
		<FormField label={m.shopping_name()} id="shopping-item-name">
			<Input id="shopping-item-name" class="h-12" maxlength={200} bind:value={name} />
		</FormField>
		<div class="flex flex-col">
			<FieldRow id="shopping-item-amount" label={m.shopping_amount()}>
				{#snippet control()}
					<NumberInput
						id="shopping-item-amount"
						class="h-10 w-28 px-3 text-right"
						bind:value={quantity}
					/>
				{/snippet}
			</FieldRow>
			<ChoiceRow
				label={m.shopping_unit()}
				value={unit}
				options={units}
				onChange={(value) => (unit = value as typeof unit)}
			/>
			<ChoiceRow
				label={m.shopping_department()}
				value={department}
				options={departments}
				onChange={(value) => (department = value)}
			/>
		</div>
		{#if department === 'order'}
			<FormField label={m.shopping_order_brand()} id="shopping-item-brand">
				<Input id="shopping-item-brand" class="h-12" maxlength={90} bind:value={brand} />
			</FormField>
		{/if}
	</div>
</ResponsiveModal>
