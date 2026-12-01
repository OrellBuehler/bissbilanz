<script lang="ts">
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import { buttonVariants } from '$lib/components/ui/button/index.js';
	import FoodDeleteConflictDialog, {
		type FoodDeleteConflict
	} from '$lib/components/foods/FoodDeleteConflictDialog.svelte';
	import { foodService } from '$lib/services/food-service.svelte';
	import { toast } from 'svelte-sonner';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		/** The food to delete; the flow starts when it is set. */
		target: { id: string; name: string } | null;
		/** Ask before deleting a food nothing uses (a detail page); a list row deletes at once. */
		confirm?: boolean;
		onDone: () => void;
		onDeleted?: (id: string) => void;
	};

	let { target, confirm = false, onDone, onDeleted }: Props = $props();

	let confirmOpen = $state(false);
	let conflict = $state<FoodDeleteConflict | null>(null);

	$effect(() => {
		if (!target) return;
		if (confirm) confirmOpen = true;
		else void remove(target, false);
	});

	async function remove(food: { id: string; name: string }, force: boolean) {
		const { error, response } = await foodService.deleteOnline(food.id, force);
		if (!force && response.status === 409 && error) {
			const details = error as {
				entryCount?: number;
				recipeCount?: number;
				supplementIngredientCount?: number;
				lastIngredientRecipes?: { id: string; name: string }[];
			};
			conflict = {
				id: food.id,
				name: food.name,
				entryCount: details.entryCount ?? 0,
				recipeCount: details.recipeCount ?? 0,
				supplementCount: details.supplementIngredientCount ?? 0,
				lastRecipes: details.lastIngredientRecipes ?? []
			};
			return;
		}
		conflict = null;
		if (error) {
			toast.error(m.foods_delete_failed());
		} else {
			// A delete leaves no trace in the delta feed, so drop the row here.
			await foodService.removeLocal([food.id]);
			onDeleted?.(food.id);
		}
		void foodService.refresh();
		onDone();
	}
</script>

<AlertDialog.Root
	bind:open={confirmOpen}
	onOpenChange={(open) => {
		if (!open && !conflict) onDone();
	}}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title
				>{m.foods_delete_confirm_title({ name: target?.name ?? '' })}</AlertDialog.Title
			>
			<AlertDialog.Description>{m.confirm_delete_description()}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action
				class={buttonVariants({ variant: 'destructive' })}
				onclick={() => {
					const food = target;
					confirmOpen = false;
					if (food) void remove(food, false);
				}}
			>
				{m.foods_delete()}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<FoodDeleteConflictDialog
	{conflict}
	onConfirm={() => {
		if (conflict) void remove(conflict, true);
	}}
	onCancel={() => {
		conflict = null;
		onDone();
	}}
/>
