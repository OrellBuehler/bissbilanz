<script lang="ts">
	import { browser } from '$app/env';
	import { toast } from 'svelte-sonner';
	import * as Sentry from '@sentry/sveltekit';
	import FoodFormModal from '$lib/components/foods/FoodFormModal.svelte';
	import { foodService, isDuplicateBarcode } from '$lib/services/food-service.svelte';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import { removeImage, uploadImage } from '$lib/utils/image-upload';
	import { DEFAULT_VISIBLE_NUTRIENTS, pickNutrients } from '$lib/nutrients';
	import * as m from '$lib/paraglide/messages';
	import type { components } from '$lib/api/generated/schema';

	type Food = components['schemas']['Food'];

	type Props = {
		/** The food to edit; the full form opens while it is set. */
		foodId: string | null;
		onClose: () => void;
		onSaved?: (id: string) => void;
	};

	let { foodId, onClose, onSaved }: Props = $props();

	let open = $state(false);
	let editingFood = $state<Food | null>(null);
	let imageUrl = $state<string | null>(null);
	let uploading = $state(false);
	let qualityOpen = $state(false);
	let visibleNutrients = $state<string[]>([...DEFAULT_VISIBLE_NUTRIENTS]);
	let nutrientsLoaded = false;

	// The full food form: every field, barcode, unit, labels and the extended
	// nutrients, the same sheet the foods list opens.
	$effect(() => {
		const id = foodId;
		if (!id) return;
		let cancelled = false;
		const failed = () => {
			if (cancelled) return;
			toast.error(m.ledger_foods_edit_load_failed());
			onClose();
		};
		void foodService
			.forEditing(id)
			.then((food) => {
				if (cancelled) return;
				if (!food) {
					failed();
					return;
				}
				editingFood = food;
				imageUrl = food.imageUrl;
				qualityOpen = false;
				open = true;
			})
			.catch((err) => {
				if (navigator.onLine) Sentry.captureException(err, { extra: { foodId: id } });
				failed();
			});
		return () => {
			cancelled = true;
		};
	});

	$effect(() => {
		if (!browser || nutrientsLoaded || !foodId) return;
		nutrientsLoaded = true;
		preferencesService
			.fetchRemote()
			.then(({ data }) => {
				if (data?.preferences?.visibleNutrients?.length) {
					visibleNutrients = data.preferences.visibleNutrients;
				}
			})
			.catch((err) => {
				if (navigator.onLine) Sentry.captureException(err);
			});
	});

	// Closing the sheet (Close, Escape, a tap outside) ends the edit.
	let wasOpen = false;
	$effect(() => {
		if (wasOpen && !open) {
			editingFood = null;
			onClose();
		}
		wasOpen = open;
	});

	const initial = $derived(
		editingFood
			? {
					name: editingFood.name,
					brand: editingFood.brand ?? '',
					servingSize: editingFood.servingSize,
					servingUnit: editingFood.servingUnit,
					calories: editingFood.calories,
					protein: editingFood.protein,
					carbs: editingFood.carbs,
					fat: editingFood.fat,
					fiber: editingFood.fiber,
					barcode: editingFood.barcode ?? '',
					isFavorite: editingFood.isFavorite,
					nutriScore: editingFood.nutriScore as 'a' | 'b' | 'c' | 'd' | 'e' | null,
					labels: editingFood.labels ?? [],
					...pickNutrients(editingFood)
				}
			: {}
	);

	const handleImageUpload = async (file: File) => {
		if (!editingFood || uploading) return;
		uploading = true;
		try {
			const newUrl = await uploadImage(file, { type: 'food', id: editingFood.id });
			if (newUrl) imageUrl = newUrl;
		} finally {
			uploading = false;
		}
	};

	const handleImageRemove = async () => {
		if (!editingFood || uploading) return;
		uploading = true;
		try {
			if (await removeImage({ type: 'food', id: editingFood.id })) imageUrl = null;
		} finally {
			uploading = false;
		}
	};

	// eslint-disable-next-line @typescript-eslint/no-explicit-any -- FoodFormData is local to FoodForm.svelte
	const save = async (payload: any) => {
		const food = editingFood;
		if (!food) return;
		const { labels, ...fields } = payload as { labels?: string[] };
		const result = await foodService.update(food.id, { ...fields, imageUrl }, { quiet: true });
		if (result.status === 'error') {
			toast.error(
				isDuplicateBarcode(result.error) ? m.detail_duplicate_barcode() : m.detail_save_failed()
			);
			return;
		}
		// Labels live in their own table: only an actual edit is sent, because a
		// user write is authoritative and replaces whatever a labeller had seeded.
		const before = food.labels ?? [];
		if (
			labels &&
			(labels.length !== before.length || labels.some((label, i) => label !== before[i]))
		) {
			try {
				const dropped = await foodService.setLabels(food.id, labels);
				if (dropped.length > 0) {
					toast.info(m.detail_labels_dropped({ labels: dropped.join(', ') }));
				}
			} catch (err) {
				Sentry.captureException(err, { extra: { foodId: food.id } });
				toast.error(m.detail_save_failed());
				return;
			}
		}
		toast.success(m.detail_saved());
		open = false;
		void foodService.refreshById(food.id);
		onSaved?.(food.id);
	};
</script>

<FoodFormModal
	bind:open
	bind:qualityOpen
	{editingFood}
	offData={null}
	offLoading={false}
	offNotFound={false}
	activeBarcode=""
	{initial}
	{imageUrl}
	{uploading}
	{visibleNutrients}
	onSave={save}
	onImageUpload={handleImageUpload}
	onImageRemove={handleImageRemove}
/>
