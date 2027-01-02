<script lang="ts">
	import { localizedPath } from '$lib/i18n';
	import { onMount } from 'svelte';
	import { Button, buttonVariants } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import LanguageSwitcher from '$lib/components/LanguageSwitcher.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import SettingRow from '$lib/components/ledger/SettingRow.svelte';
	import ChoiceRow from '$lib/components/ledger/ChoiceRow.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import SettingsSubheader from '$lib/components/settings/SettingsSubheader.svelte';
	import { theme, setThemePreference, type ThemePreference } from '$lib/stores/theme.svelte';
	import { SortableList, sortItems } from '@rodrigodagostino/svelte-sortable-list';
	import { autoScroll } from '@rodrigodagostino/svelte-sortable-list/modules';
	import GripVertical from '@lucide/svelte/icons/grip-vertical';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Plus from '@lucide/svelte/icons/plus';
	import Download from '@lucide/svelte/icons/download';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import { getUser } from '$lib/stores/auth.svelte';
	import TrainingSettings from '$lib/components/training/TrainingSettings.svelte';
	import { resetAll as resetDismissedHints } from '$lib/stores/hints.svelte';
	import { toast } from 'svelte-sonner';
	import * as Sentry from '@sentry/sveltekit';
	import { api } from '$lib/api/client';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { db } from '$lib/db';
	import { liveQuery } from 'dexie';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import { goalsService } from '$lib/services/goals-service.svelte';
	import { reminderService } from '$lib/services/reminder-service.svelte';
	import { DEFAULT_MEAL_TYPES } from '$lib/utils/meals';
	import { mealLabel } from '$lib/utils/meal-label';
	import { formatNumber, inputText } from '$lib/utils/number';
	import * as m from '$lib/paraglide/messages';
	import NutrientSelector from './NutrientSelector.svelte';
	import NutrientReferenceEditor from './NutrientReferenceEditor.svelte';
	import {
		DEFAULT_NUTRIENT_REFERENCE_SET,
		nutrientReferenceSet,
		type NutrientReferenceSet
	} from '$lib/analytics/nutrient-reference-sets';
	import AiTaskProcessorSelector from './AiTaskProcessorSelector.svelte';
	import AssistantOptions from './AssistantOptions.svelte';
	import ChatApprovalsDialog from '$lib/components/chat/ChatApprovalsDialog.svelte';
	import { approvalStatusText, chatPossible } from '$lib/chat/approvals';
	import { effectiveProcessor, type AiProcessor } from '$lib/utils/claude-tasks';
	import {
		DEFAULT_TODAY_HERO_FIGURE,
		todayHeroFigure,
		type TodayHeroFigure
	} from '$lib/utils/today-hero';
	import FavoriteMealTimeframeManager, {
		type AssignmentMode,
		type TimeframeDraft
	} from './FavoriteMealTimeframeManager.svelte';
	import WidgetOrderEditor, { type WidgetVisibility } from './WidgetOrderEditor.svelte';
	import DataImport from './DataImport.svelte';
	import FoodEnrichment from './FoodEnrichment.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let mealTypes: Array<{ id: string; name: string; sortOrder: number }> = $state([]);
	let deleteAccountOpen = $state(false);
	let deletingAccount = $state(false);
	let exportingData = $state(false);
	let approvalsOpen = $state(false);
	let newName = $state('');

	let mealOrder = $state<Array<{ id: string; name: string; isDefault: boolean }>>([]);
	let startPage = $state('dashboard');
	let biologicalSex = $state('unset');
	let heroFigure = $state<TodayHeroFigure>(DEFAULT_TODAY_HERO_FIGURE);
	let referenceSet = $state<NutrientReferenceSet>(DEFAULT_NUTRIENT_REFERENCE_SET);
	let waterGoalMl = $state('2000');
	let favoriteMealAssignmentMode = $state<AssignmentMode>('time_based');
	let favoriteMealTimeframes = $state<TimeframeDraft[]>([]);

	const cachedPrefs = useLiveQuery(() => preferencesService.preferences(), undefined);
	const goalsQuery = useLiveQuery(() => goalsService.goals(), undefined);
	// Counted directly: the service's time-ordered query needs an index the local table lacks.
	const reminderCount = useLiveQuery(() => liveQuery(() => db.reminders.count()), 0);

	const prefsLoaded = $derived(cachedPrefs.value != null);
	const calorieGoal = $derived(goalsQuery.value?.calorieGoal ?? null);

	const widgetOrderKeys = $derived(
		cachedPrefs.value?.widgetOrder ?? [
			'fasting',
			'water',
			'activity',
			'notes',
			'chart',
			'favorites',
			'recipe-suggestions',
			'supplements',
			'weight',
			'summary',
			'daylog'
		]
	);

	const widgetVisibility = $derived.by((): WidgetVisibility => {
		const p = cachedPrefs.value;
		return {
			chart: p?.showChartWidget ?? true,
			favorites: p?.showFavoritesWidget ?? true,
			recipeSuggestions: p?.showRecipeSuggestionsWidget ?? true,
			supplements: p?.showSupplementsWidget ?? true,
			weight: p?.showWeightWidget ?? true,
			mealBreakdown: p?.showMealBreakdownWidget ?? true,
			topFoods: p?.showTopFoodsWidget ?? true,
			sleep: p?.showSleepWidget ?? true,
			fasting: p?.showFastingWidget ?? true,
			water: p?.showWaterWidget ?? true,
			activity: p?.showActivityWidget ?? true,
			notes: p?.showNotesWidget ?? true,
			training: p?.showTrainingWidget ?? false,
			ratingPrompt: p?.showRatingPromptWidget ?? true
		};
	});

	$effect(() => {
		preferencesService.refresh();
	});

	$effect(() => {
		const p = cachedPrefs.value;
		if (p) {
			startPage = p.startPage ?? 'dashboard';
			biologicalSex = p.biologicalSex ?? 'unset';
			heroFigure = todayHeroFigure(p.todayHeroFigure);
			referenceSet = nutrientReferenceSet(p.nutrientReferenceSet);
			waterGoalMl = String(p.waterGoalMl ?? 2000);
			favoriteMealAssignmentMode = (p.favoriteMealAssignmentMode ?? 'time_based') as AssignmentMode;
			favoriteMealTimeframes = (p.favoriteMealTimeframes ?? []).map((row) => {
				const startH = Math.floor(row.startMinute / 60)
					.toString()
					.padStart(2, '0');
				const startM = (row.startMinute % 60).toString().padStart(2, '0');
				const endH = Math.floor(row.endMinute / 60)
					.toString()
					.padStart(2, '0');
				const endM = (row.endMinute % 60).toString().padStart(2, '0');
				return {
					id: row.id ?? crypto.randomUUID(),
					mealType: row.mealType,
					customMealTypeId: row.customMealTypeId ?? null,
					startTime: `${startH}:${startM}`,
					endTime: `${endH}:${endM}`
				};
			});
			buildMealOrder(p.mealOrder ?? ['Breakfast', 'Lunch', 'Dinner', 'Snacks']);
		}
	});

	const referencedCustomMealTypeIds = $derived(
		new Set(favoriteMealTimeframes.map((row) => row.customMealTypeId).filter(Boolean) as string[])
	);

	const savePreference = async (key: string, value: unknown) => {
		try {
			const ok = await preferencesService.update({ [key]: value } as Parameters<
				typeof preferencesService.update
			>[0]);
			if (ok) toast.success(m.settings_saved(), { duration: 1500 });
			else toast.error(m.settings_save_failed());
		} catch (err) {
			Sentry.captureException(err, { extra: { key } });
			toast.error(m.settings_save_failed());
		}
	};

	const saveWaterGoal = async () => {
		const current = cachedPrefs.value?.waterGoalMl ?? 2000;
		const goalText = inputText(waterGoalMl);
		if (goalText === '') {
			// Clearing the field restores the default goal.
			waterGoalMl = '2000';
			if (current === 2000) return;
			await savePreference('waterGoalMl', null);
			return;
		}
		const parsed = Math.round(Number(goalText));
		if (!Number.isFinite(parsed) || parsed < 250 || parsed > 10000) {
			waterGoalMl = String(current);
			return;
		}
		waterGoalMl = String(parsed);
		if (parsed === current) return;
		await savePreference('waterGoalMl', parsed);
	};

	const saveVisibleNutrients = async (keys: string[]) => {
		return preferencesService.update({ visibleNutrients: keys });
	};

	const saveCustomReferences = async (values: Record<string, number> | null) => {
		return preferencesService.update({ customNutrientReferences: values });
	};

	const saveAiTaskProcessor = async (values: {
		aiTaskProcessor: AiProcessor;
		aiTaskAutoLog: boolean;
	}) => {
		return preferencesService.update(values);
	};

	const saveAssistantOptions = async (values: Parameters<typeof preferencesService.update>[0]) => {
		return preferencesService.update(values);
	};

	const saveFavoriteLogging = async (config: {
		favoriteMealAssignmentMode: AssignmentMode;
		favoriteMealTimeframes: Array<Omit<TimeframeDraft, 'id'>>;
	}) => {
		return preferencesService.update(config);
	};

	const defaultMealSet = new Set(DEFAULT_MEAL_TYPES as readonly string[]);

	const buildMealOrder = (order: string[]) => {
		const names = new Set([...order, ...mealTypes.map((mt) => mt.name)]);
		mealOrder = [...names].map((name) => ({
			id: name,
			name,
			isDefault: defaultMealSet.has(name)
		}));
	};

	const loadMealTypes = async () => {
		const { data } = await api.GET('/api/meal-types');
		if (data) mealTypes = data.mealTypes;
		const p = cachedPrefs.value;
		buildMealOrder(p?.mealOrder ?? mealOrder.map((mo) => mo.name));
	};

	const addMealType = async () => {
		if (!newName.trim()) return;
		const { error } = await api.POST('/api/meal-types', {
			body: { name: newName, sortOrder: mealTypes.length + 1 }
		});
		if (error) {
			toast.error((error as { error?: string })?.error ?? m.settings_save_failed());
			return;
		}
		const addedName = newName.trim();
		newName = '';
		await loadMealTypes();
		const newOrder = [...mealOrder.map((mo) => mo.name), addedName];
		const unique = [...new Set(newOrder)];
		await savePreference('mealOrder', unique);
		buildMealOrder(unique);
	};

	const removeMealType = async (id: string) => {
		if (referencedCustomMealTypeIds.has(id)) {
			toast.error(m.settings_remove_favorites_timeframe_first());
			return;
		}
		const meal = mealTypes.find((mt) => mt.id === id);
		const { error } = await api.DELETE('/api/meal-types/{id}', {
			params: { path: { id } }
		});
		if (!error) {
			await loadMealTypes();
			if (meal) {
				const newOrder = mealOrder.filter((mo) => mo.name !== meal.name).map((mo) => mo.name);
				await savePreference('mealOrder', newOrder);
				buildMealOrder(newOrder);
			}
			return;
		}
		toast.error((error as { error?: string })?.error ?? m.settings_save_failed());
	};

	const handleMealSort = (event: SortableList.RootEvents['ondragend']) => {
		const { draggedItemIndex, targetItemIndex, isCanceled } = event;
		if (isCanceled || targetItemIndex === null || targetItemIndex === draggedItemIndex) return;
		mealOrder = sortItems(mealOrder, draggedItemIndex, targetItemIndex);
		const newOrder = mealOrder.map((mo) => mo.name);
		savePreference('mealOrder', newOrder);
	};

	const appVersion = import.meta.env.VITE_APP_VERSION || 'dev';
	const user = $derived(getUser());

	const showTipsAgain = () => {
		resetDismissedHints();
		toast.success(m.settings_show_tips_again_toast());
	};

	onMount(() => {
		loadMealTypes();
		void goalsService.refresh();
		void reminderService.refresh();
	});

	async function exportData() {
		if (exportingData) return;
		exportingData = true;
		try {
			const response = await fetch('/api/account/export');
			if (!response.ok) throw new Error('Request failed');
			const blob = await response.blob();
			const filename =
				response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ??
				'bissbilanz-export.zip';
			const url = URL.createObjectURL(blob);
			const anchor = document.createElement('a');
			anchor.href = url;
			anchor.download = filename;
			anchor.click();
			URL.revokeObjectURL(url);
		} catch (err) {
			Sentry.captureException(err);
			toast.error(m.settings_export_failed());
		} finally {
			exportingData = false;
		}
	}

	async function deleteAccount() {
		if (deletingAccount) return;
		deletingAccount = true;
		try {
			const response = await fetch('/api/account', { method: 'DELETE' });
			if (!response.ok) throw new Error('Request failed');
			const { clearAllData, clearCacheStorage } = await import('$lib/db');
			await clearAllData().catch((err) => Sentry.captureException(err, { level: 'warning' }));
			await clearCacheStorage().catch((err) => Sentry.captureException(err, { level: 'warning' }));
			window.location.href = localizedPath('/');
		} catch (err) {
			Sentry.captureException(err);
			toast.error(m.settings_delete_account_failed());
			deletingAccount = false;
			deleteAccountOpen = false;
		}
	}
</script>

<!--
	Settings as a ledger: groups as on the mobile apps, one hairline row per
	setting with its current value on the right. Two columns on a wide screen.
-->
<div class="grid items-start gap-x-14 gap-y-8 xl:grid-cols-2">
	<div class="flex min-w-0 flex-col gap-8">
		<LedgerSection title={m.ledger_settings_group_food()} id="settings-food">
			<NutrientSelector
				initialVisible={cachedPrefs.value?.visibleNutrients}
				onSave={saveVisibleNutrients}
			/>
			<SettingsSubheader
				title={m.settings_custom_meals()}
				description={m.settings_meal_order_desc()}
			/>
			{#if prefsLoaded}
				<SortableList.Root gap={0} modules={[autoScroll()]} ondragend={handleMealSort}>
					{#each mealOrder as meal, index (meal.id)}
						{@const customMeal = meal.isDefault
							? undefined
							: mealTypes.find((mt) => mt.name === meal.name)}
						<SortableList.Item id={meal.id} {index}>
							<div class="flex min-h-12 items-center gap-2 border-b border-hairline bg-ground">
								<SortableList.Handle>
									<span
										class="-ml-2 flex size-9 cursor-grab items-center justify-center text-ink-tertiary"
									>
										<GripVertical class="size-[18px]" />
									</span>
								</SortableList.Handle>
								<span class="type-body min-w-0 flex-1 break-words text-ink">
									{meal.isDefault ? mealLabel(meal.name) : meal.name}
								</span>
								{#if meal.isDefault}
									<span class="type-label shrink-0 text-ink-secondary">
										{m.settings_default_meal()}
									</span>
								{:else if customMeal}
									<Button
										variant="ghost"
										size="icon"
										class="-mr-2.5 text-ink-secondary hover:text-destructive"
										disabled={referencedCustomMealTypeIds.has(customMeal.id)}
										aria-label={`${m.settings_remove()}: ${meal.name}`}
										title={referencedCustomMealTypeIds.has(customMeal.id)
											? m.settings_remove_favorites_timeframe_first()
											: m.settings_remove()}
										onclick={() => removeMealType(customMeal.id)}
									>
										<Trash2 class="size-[18px]" />
									</Button>
								{/if}
							</div>
						</SortableList.Item>
					{/each}
				</SortableList.Root>
			{/if}
			<form
				class="flex gap-2 pt-3"
				onsubmit={(event) => {
					event.preventDefault();
					void addMealType();
				}}
			>
				<Input
					class="min-w-0 flex-1"
					placeholder={m.settings_add_meal_placeholder()}
					aria-label={m.settings_add_meal_placeholder()}
					bind:value={newName}
				/>
				<Button
					type="submit"
					variant="outline"
					size="icon"
					disabled={!newName.trim()}
					aria-label={m.settings_add()}
					title={m.settings_add()}
				>
					<Plus class="size-5" />
				</Button>
			</form>
		</LedgerSection>

		<LedgerSection title={m.ledger_settings_group_tracking()} id="settings-tracking">
			<SettingRow
				label={m.ledger_settings_daily_goals()}
				href="/goals"
				value={calorieGoal != null ? `${formatNumber(calorieGoal)} ${m.ledger_kcal()}` : undefined}
				chevron
			/>
			<SettingRow
				label={m.settings_water_goal()}
				description={m.settings_water_goal_desc()}
				labelFor="water-goal"
			>
				{#snippet control()}
					<div class="flex items-center gap-2">
						<Input
							id="water-goal"
							type="number"
							inputmode="numeric"
							min="250"
							max="10000"
							step="50"
							class="h-9 w-[5.5rem] text-right"
							aria-label={m.settings_water_goal_label()}
							bind:value={waterGoalMl}
							onblur={saveWaterGoal}
							onkeydown={(e: KeyboardEvent) => e.key === 'Enter' && saveWaterGoal()}
						/>
						<span class="type-label w-6 text-ink-secondary">{m.day_unit_ml()}</span>
					</div>
				{/snippet}
			</SettingRow>
			<SettingRow
				label={m.settings_tab_reminders()}
				href="/settings/reminders"
				value={reminderCount.value > 0 ? reminderCount.value : undefined}
				chevron
			/>
		</LedgerSection>

		<TrainingSettings {savePreference} />

		<LedgerSection title={m.ledger_settings_group_analysis()} id="settings-analysis">
			<ChoiceRow
				label={m.settings_biological_sex()}
				description={m.settings_biological_sex_desc()}
				value={biologicalSex}
				options={[
					{ value: 'female', label: m.settings_sex_female() },
					{ value: 'male', label: m.settings_sex_male() },
					{ value: 'unset', label: m.settings_sex_unset() }
				]}
				onChange={(v) => {
					biologicalSex = v;
					savePreference('biologicalSex', v === 'unset' ? null : v);
				}}
			/>
			<ChoiceRow
				label={m.ledger_settings_reference_values()}
				description={m.ledger_settings_reference_values_desc()}
				value={referenceSet}
				options={[
					{ value: 'us', label: m.ledger_settings_reference_us() },
					{ value: 'ch', label: m.ledger_settings_reference_ch() },
					{ value: 'custom', label: m.ledger_settings_reference_custom() }
				]}
				onChange={(v) => {
					referenceSet = nutrientReferenceSet(v);
					void savePreference('nutrientReferenceSet', referenceSet);
				}}
			/>
			{#if referenceSet === 'ch'}
				<p class="type-label border-b border-hairline py-3 text-ink-secondary">
					<NumText text={m.ledger_settings_reference_ch_note()} />
				</p>
			{/if}
			{#if referenceSet === 'custom'}
				<NutrientReferenceEditor
					saved={cachedPrefs.value?.customNutrientReferences}
					sex={cachedPrefs.value?.biologicalSex ?? null}
					onSave={saveCustomReferences}
				/>
			{/if}
		</LedgerSection>

		<LedgerSection title={m.ledger_settings_group_integrations()} id="settings-integrations">
			{#if data.mcpEnabled}
				<SettingRow label={m.mcp_connect_title()} href="/settings/mcp" chevron />
			{/if}
			<AiTaskProcessorSelector
				initialProcessor={cachedPrefs.value ? effectiveProcessor(cachedPrefs.value) : undefined}
				claude={cachedPrefs.value?.claude}
				initialAutoLog={cachedPrefs.value?.aiTaskAutoLog}
				onSave={saveAiTaskProcessor}
			/>
			<AssistantOptions prefs={cachedPrefs.value} onSave={saveAssistantOptions} />
			{#if chatPossible(cachedPrefs.value?.claude)}
				<SettingRow
					label={m.chat_web_approvals_setting()}
					description={m.chat_web_approvals_setting_hint()}
					value={approvalStatusText(cachedPrefs.value)}
					chevron
					onclick={() => (approvalsOpen = true)}
				/>
			{/if}
			<FoodEnrichment />
		</LedgerSection>
	</div>

	<div class="flex min-w-0 flex-col gap-8">
		<LedgerSection title={m.ledger_settings_group_personalization()} id="settings-personalization">
			<LanguageSwitcher {savePreference} />
			<ChoiceRow
				label={m.ledger_appearance()}
				description={m.ledger_appearance_desc()}
				value={theme.preference}
				options={[
					{ value: 'system', label: m.ledger_theme_system() },
					{ value: 'light', label: m.ledger_theme_light() },
					{ value: 'dark', label: m.ledger_theme_dark() }
				]}
				onChange={(value) => setThemePreference(value as ThemePreference)}
			/>
			<ChoiceRow
				label={m.settings_start_page()}
				value={startPage}
				options={[
					{ value: 'dashboard', label: m.settings_start_page_dashboard() },
					{ value: 'favorites', label: m.settings_start_page_favorites() }
				]}
				onChange={(v) => {
					startPage = v;
					savePreference('startPage', v);
				}}
			/>
			<ChoiceRow
				label={m.ledger_settings_today_figure()}
				description={m.ledger_settings_today_figure_desc()}
				value={heroFigure}
				options={[
					{ value: 'remaining', label: m.ledger_settings_today_figure_remaining() },
					{ value: 'eaten', label: m.ledger_settings_today_figure_eaten() },
					{ value: 'budget', label: m.ledger_settings_today_figure_budget() }
				]}
				onChange={(v) => {
					heroFigure = todayHeroFigure(v);
					void savePreference('todayHeroFigure', heroFigure);
				}}
			/>
			{#if prefsLoaded}
				<WidgetOrderEditor
					order={widgetOrderKeys}
					visibility={widgetVisibility}
					training={cachedPrefs.value?.trainingEnabled === true}
					onSavePreference={savePreference}
				/>
			{/if}
			<FavoriteMealTimeframeManager
				bind:mode={favoriteMealAssignmentMode}
				bind:timeframes={favoriteMealTimeframes}
				{mealTypes}
				onSave={saveFavoriteLogging}
				onModeChange={(mode) => savePreference('favoriteMealAssignmentMode', mode)}
			/>
		</LedgerSection>

		<LedgerSection title={m.settings_account()} id="settings-account">
			{#if user}
				<div class="flex min-h-12 flex-col justify-center gap-0.5 border-b border-hairline py-3">
					<p class="type-body break-words text-ink">{user.name || user.email}</p>
					{#if user.name && user.email}
						<p class="type-label break-all text-ink-secondary">{user.email}</p>
					{/if}
				</div>
			{/if}
			<SettingRow
				label={m.signin_security_row()}
				description={m.signin_security_row_desc()}
				href="/settings/security"
				chevron
			/>
			<SettingsSubheader title={m.ledger_settings_your_data()} />
			<SettingRow
				label={m.settings_export_download()}
				description={m.settings_export_data_desc()}
				icon={Download}
				busy={exportingData}
				onclick={exportData}
			/>
			<DataImport />
			<SettingRow
				label={m.settings_delete_account()}
				description={m.settings_delete_account_desc()}
				tone="destructive"
				icon={Trash2}
				onclick={() => (deleteAccountOpen = true)}
			/>
		</LedgerSection>

		<LedgerSection title={m.settings_help_title()} id="settings-help">
			<SettingRow
				label={m.settings_help_link()}
				description={m.settings_help_desc()}
				href="/help"
				chevron
			/>
			<SettingRow label={m.settings_show_tips_again()} onclick={showTipsAgain} />
			<SettingRow
				label={m.ledger_settings_privacy_policy()}
				href="/privacy"
				chevron
				divider={false}
			/>
			<p class="type-meta pt-3 text-ink-secondary">
				{m.settings_version()} <span data-testid="app-version">{appVersion}</span>
			</p>
		</LedgerSection>
	</div>
</div>

<ChatApprovalsDialog bind:open={approvalsOpen} />

<AlertDialog.Root bind:open={deleteAccountOpen}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title class="text-left">
				{m.settings_delete_account_confirm_title()}
			</AlertDialog.Title>
			<AlertDialog.Description>
				{m.settings_delete_account_confirm_desc()}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<Button
			variant="outline"
			class="w-full"
			disabled={exportingData || deletingAccount}
			onclick={exportData}
		>
			{#if exportingData}
				<LoaderCircle class="size-4 animate-spin" />
			{:else}
				<Download class="size-4" />
			{/if}
			{m.settings_delete_account_export_first()}
		</Button>
		<AlertDialog.Footer>
			<AlertDialog.Cancel disabled={deletingAccount}>{m.cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action
				class={buttonVariants({ variant: 'destructive' })}
				disabled={deletingAccount}
				onclick={(e) => {
					e.preventDefault();
					deleteAccount();
				}}
			>
				<Trash2 class="size-4" />
				{m.settings_delete_account_confirm()}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
