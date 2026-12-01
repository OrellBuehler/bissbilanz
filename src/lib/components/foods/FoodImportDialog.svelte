<script lang="ts">
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Download from '@lucide/svelte/icons/download';
	import FileUp from '@lucide/svelte/icons/file-up';
	import * as m from '$lib/paraglide/messages';
	import {
		buildFoodCsvTemplate,
		parseFoodCsv,
		type FoodCsvError,
		type FoodCsvParseResult
	} from '$lib/foods/csv';

	type Props = {
		open: boolean;
		importing?: boolean;
		onImport: (foods: FoodCsvParseResult['rows'][number]['food'][]) => void;
	};

	let { open = $bindable(false), importing = false, onImport }: Props = $props();

	let fileName = $state('');
	let parsed = $state<FoodCsvParseResult | null>(null);
	let fileInput = $state<HTMLInputElement | null>(null);

	$effect(() => {
		if (!open) {
			fileName = '';
			parsed = null;
		}
	});

	async function handleFile(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		fileName = file.name;
		parsed = parseFoodCsv(await file.text());
		// Let the same file be picked again after a fix.
		input.value = '';
	}

	function downloadTemplate() {
		const blob = new Blob([buildFoodCsvTemplate()], { type: 'text/csv;charset=utf-8' });
		const url = URL.createObjectURL(blob);
		const link = document.createElement('a');
		link.href = url;
		link.download = 'bissbilanz-foods-template.csv';
		link.click();
		URL.revokeObjectURL(url);
	}

	function describe(error: FoodCsvError) {
		const column = error.column ?? '';
		switch (error.code) {
			case 'missing_header':
				return m.foods_csv_error_missing_header();
			case 'missing_required_column':
				return m.foods_csv_error_missing_required_column({ column });
			case 'missing_name':
				return m.foods_csv_error_missing_name();
			case 'invalid_number':
				return m.foods_csv_error_invalid_number({ column });
			case 'negative_number':
				return m.foods_csv_error_negative_number({ column });
			case 'invalid_serving_size':
				return m.foods_csv_error_invalid_serving_size();
			case 'invalid_serving_unit':
				return m.foods_csv_error_invalid_serving_unit();
		}
	}
</script>

{#snippet importFooter()}
	{#if parsed}
		<Button
			size="lg"
			class="w-full"
			disabled={importing || parsed.rows.length === 0}
			onclick={() => onImport(parsed?.rows.map((row) => row.food) ?? [])}
		>
			{#if importing}<LoaderCircle class="animate-spin" />{/if}
			{m.foods_import_submit({ count: parsed.rows.length })}
		</Button>
	{/if}
{/snippet}

<ResponsiveModal
	openFull
	bind:open
	footer={parsed ? importFooter : undefined}
	title={m.foods_import_title()}
	description={m.foods_import_description()}
>
	<div class="flex flex-col gap-6 pt-2">
		<input
			bind:this={fileInput}
			type="file"
			accept=".csv,text/csv"
			class="sr-only"
			tabindex="-1"
			aria-label={m.foods_import_choose_file()}
			disabled={importing}
			onchange={handleFile}
		/>
		<div class="flex flex-wrap gap-2">
			<Button variant="outline" disabled={importing} onclick={() => fileInput?.click()}>
				<FileUp />
				{m.foods_import_choose_file()}
			</Button>
			<Button variant="ghost" onclick={downloadTemplate}>
				<Download />
				{m.foods_import_template()}
			</Button>
		</div>

		{#if parsed}
			<section class="flex flex-col">
				<SectionHeader title={fileName || m.foods_import_title()} />
				<p class="type-body-dense flex min-h-10 items-center border-b border-hairline text-ink">
					<span>
						<NumText
							format={(value) => m.foods_import_valid_rows({ count: value })}
							value={parsed.rows.length}
						/>
					</span>
				</p>
				{#if parsed.unknownColumns.length > 0}
					<p class="type-label border-b border-hairline py-2.5 text-ink-secondary">
						{m.foods_import_unknown_columns({ columns: parsed.unknownColumns.join(', ') })}
					</p>
				{/if}
				{#if parsed.errors.length > 0}
					<p class="type-label pt-3 pb-1 font-medium text-warning">
						<NumText
							format={(value) => m.foods_import_error_rows({ count: value })}
							value={parsed.errors.length}
						/>
					</p>
					<ul class="max-h-48 overflow-y-auto">
						{#each parsed.errors.slice(0, 50) as error (`${error.line}:${error.column ?? ''}:${error.code}`)}
							<li class="flex gap-3 border-b border-hairline py-2">
								<span class="type-meta shrink-0 pt-px text-ink">
									<NumText format={(line) => m.foods_import_row({ line })} value={error.line} />
								</span>
								<span class="type-label min-w-0 text-ink-secondary">{describe(error)}</span>
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		{/if}
	</div>
</ResponsiveModal>
