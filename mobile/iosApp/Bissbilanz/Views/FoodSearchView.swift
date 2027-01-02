import SwiftData
import SwiftUI

/// The food picker. With a `date` it is Log food: a "Log to <meal>" header,
/// the search field with the scanner beside it, Recent / Favorites / All foods
/// / Recipes, and rows that expand in place into a stepper and an add button
/// (the row's "+" adds one serving directly); on today Recent opens with
/// "Fits what's left" (`BudgetSuggestions.fits`). Without a date it is the Foods
/// tab: the same list as a catalog, where a row opens the log form and the
/// header holds the create, share, import and merge actions, with a Rated tab
/// that groups the user's own verdicts from five stars down.
struct FoodSearchView: View {
    /// Presented with `sheet(item:)` so the export sheet is built with the
    /// picked ids; an `isPresented` sheet captured the empty list and its
    /// state stuck on "All".
    struct ShareSelection: Identifiable {
        let id = UUID()
        let foodIds: [String]
    }

    enum PickerTab: Hashable {
        case recent
        case favorites
        case all
        case recipes
        case rated
    }

    @Environment(FoodRepository.self) private var foodRepository
    @Environment(EntryRepository.self) private var entryRepository
    @Environment(RecipeRepository.self) private var recipeRepository
    @Environment(GoalsRepository.self) private var goalsRepository
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @Environment(AppModeManager.self) private var appMode
    @Environment(ConnectivityMonitor.self) private var connectivity
    @Environment(\.dismiss) private var dismiss
    @Environment(\.modelContext) private var modelContext
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// Pushed (from Settings) rather than a tab root or the Log food sheet:
    /// the native bar stays then, with its back button.
    @Environment(\.isPresented) private var isPresented

    var date: String?
    /// Prefills the search field — the Visual Intelligence "more results"
    /// hand-off (`FoodVisualIntelligenceSearchIntent`) opens this screen with
    /// its best-guess label already typed in.
    var initialQuery: String?
    /// The meal Log food opens on (a dashboard meal's "+"); the clock's otherwise.
    var initialMealType: String?
    /// Plan mode: "+" and the expanded row's button plan a meal instead of
    /// logging an entry, and the sheet closes.
    var plan: PlanRequest?
    /// Told when a meal was planned, before the sheet closes.
    var onPlanned: () -> Void = {}

    @Environment(MealPlanRepository.self) private var mealPlanRepository
    @State private var planDate: String?
    @State private var planPeople = 1
    /// The people of the swapped meal, which the new dish keeps.
    @State private var planDefaultPeople = 1
    @State private var showPlanEatingOut = false
    @State private var showPlanNote = false
    @State private var planNote = ""

    @State private var query = ""
    @State private var searchResults: [Food] = []
    @State private var offOutcome = OpenFoodFactsSearchOutcome.absent
    /// Waiting for the pause in typing counts as searching.
    @State private var isSearchingOff = false
    /// When the query last changed: Open Food Facts waits for a pause in typing.
    @State private var typedAt = ContinuousClock.now
    @State private var isResolvingOff = false
    @State private var allFoods: [Food] = []
    @State private var allFoodsOffset = 0
    @State private var canLoadMoreAll = true
    @State private var isLoadingMoreAll = false
    @State private var allFoodsTask: Task<Void, Never>?
    @State private var recentFoods: [Food] = []
    @State private var recentLoaded = false
    @State private var favoriteFoods: [Food] = []
    /// By name; nil until the Rated tab has read them.
    @State private var ratedFoods: [Food]?
    /// The food whose sheet is open or was the last one open.
    @State private var openedFoodId: String?
    /// Nil until the user picks a tab: Log food opens on Recent, Foods on All.
    @State private var pickedTab: PickerTab?
    @State private var isSearching = false
    @State private var selectedFood: Food?
    @State private var allRecipes: [Recipe] = []
    @State private var selectedRecipe: Recipe?
    /// The amount the recipe log sheet opens with: a suggestion's proposed one, else one serving.
    @State private var selectedRecipeServings: Double?
    @State private var editingFood: Food?
    @State private var showCreateFood = false
    @State private var showCreateRecipe = false
    @State private var showShareFoods = false
    @State private var shareSelection: ShareSelection?
    @State private var showImportPackage = false
    @State private var showDuplicates = false
    @State private var showScanner = false
    @State private var showQuickEntry = false
    @State private var showAIMeal = false
    @State private var searchTask: Task<Void, Never>?
    @State private var offTask: Task<Void, Never>?
    @State private var ownSearch = OwnFoodSearch()
    @State private var errorMessage: String?
    @State private var toastMessage: String?
    /// Multi-select for merging or sharing: checkmarks on the left of every
    /// list, and share / merge buttons pinned to the bottom.
    @State private var isSelecting = false
    @State private var selectedIds: Set<String> = []
    @State private var mergeCandidates: FoodMergeCandidates?
    /// The meal Log food files under; the header's menu changes it.
    @State private var mealType = MealTiming.mealForCurrentTime()
    /// The same list the log form offers, learned from the log.
    @State private var mealTypes = WidgetSnapshotWriter.standardMealTypes
    /// The row opened in place, with its serving count.
    @State private var expandedFoodId: String?
    @State private var expandedServings: Double = 1
    /// The day's calories left before the expanded entry, for its "leaves …" line.
    @State private var remainingCalories: Double?
    @State private var isAdding = false
    /// "Fits what's left" at the top of Recent: today only, from this device's store.
    @State private var fits: [FitSuggestion] = []
    @State private var fitsTask: Task<Void, Never>?
    /// The Swiss Food Composition Database's group of a search, between the
    /// user's own foods and Open Food Facts.
    @State private var swiss = SwissFoodResults()
    @State private var swissTask: Task<Void, Never>?
    @State private var swissDetail: SwissFoodProduct?
    @State private var swissTemplate: SwissFoodProduct?
    @State private var adoptingSwissIds: Set<String> = []
    /// The query the own-food results belong to, once its search has read them.
    @State private var searchedQuery: String?

    private var isLogMode: Bool {
        date != nil
    }

    private var shownPlanDate: String {
        planDate ?? plan?.date ?? DateFormatting.today
    }

    /// The catalog pushed onto another stack: the native bar with its back
    /// button replaces the Ledger header.
    private var isPushedCatalog: Bool {
        !isLogMode && isPresented
    }

    private var tabs: [PickerTab] {
        isLogMode ? [.recent, .favorites, .all, .recipes] : [.all, .recent, .favorites, .rated]
    }

    private var currentTab: PickerTab {
        pickedTab ?? (isLogMode ? .recent : .all)
    }

    private var tabBinding: Binding<PickerTab> {
        Binding(
            get: { currentTab },
            set: { tab in
                pickedTab = tab
                expandedFoodId = nil
            }
        )
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 18) {
                if !isPushedCatalog {
                    header
                }
                FoodPickerSearchRow(query: $query, showsScanner: isLogMode && plan == nil) {
                    showScanner = true
                }
                LedgerUnderlineTabs(selection: tabBinding, tabs: tabs) { title(for: $0) }
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, isPushedCatalog ? 12 : (isLogMode ? 16 : 8))

            Group {
                switch currentTab {
                case .recent: recentTab
                case .favorites: favoritesTab
                case .recipes: recipesTab
                case .rated: ratedTab
                case .all: allTab
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            .scrollDismissesKeyboard(.immediately)
            .environment(\.editMode, .constant(isSelecting ? .active : .inactive))
        }
        .ledgerScreenBackground()
        .ledgerStatusBarBackground()
        .safeAreaInset(edge: .bottom) {
            if isSelecting {
                selectionActions
            }
        }
        .navigationTitle(plan == nil ? L10n.foods : L10n.mealPlanPlanTitle)
        .ledgerNavigationBar(isRoot: !isPushedCatalog)
        .ledgerToolbarActions {
            if isPushedCatalog {
                catalogHeaderActions
            }
        }
        .modifier(FoodPickerSheets(
            date: date,
            selectedFood: $selectedFood,
            selectedRecipe: $selectedRecipe,
            recipeServings: selectedRecipeServings,
            editingFood: $editingFood,
            showCreateFood: $showCreateFood,
            showCreateRecipe: $showCreateRecipe,
            showShareFoods: $showShareFoods,
            shareSelection: $shareSelection,
            showImportPackage: $showImportPackage,
            showDuplicates: $showDuplicates,
            showScanner: $showScanner,
            showQuickEntry: $showQuickEntry,
            showAIMeal: $showAIMeal,
            toastMessage: $toastMessage,
            onSheetDismissed: {
                resignSearchKeyboard()
                Task { await refreshOpenedFood() }
            },
            onFoodUpdated: { foodUpdated($0) },
            onFoodCreated: {
                Task {
                    await loadAll()
                    await loadRecent()
                }
            },
            onLogged: {
                refreshRemaining()
                refreshFits()
            }
        ))
        .modifier(SwissFoodSheets(
            mealName: isLogMode ? L10n.mealName(mealType) : nil,
            detail: $swissDetail,
            template: $swissTemplate,
            onLog: { await logSwissFromDetail($0, servings: $1) },
            onCreated: { swissFoodCreated($0) },
            onSheetDismissed: { resignSearchKeyboard() }
        ))
        .sheet(item: $mergeCandidates) { candidates in
            FoodMergeSheet(candidates: candidates) { merged in
                endSelection()
                toastMessage = L10n.foodsMergeSuccess
                foodUpdated(merged)
                Task {
                    await loadAll()
                    await loadRecent()
                    await loadFavorites()
                    await search(query)
                }
            }
            .ledgerSheet()
        }
        .onChange(of: query) { previous, newValue in
            typedAt = ContinuousClock.now
            // Typing in Log food searches everything, as the All tab did when
            // it was the first one.
            if isLogMode, previous.isEmpty, !newValue.isEmpty, currentTab == .recent || currentTab == .favorites {
                pickedTab = .all
            }
            expandedFoodId = nil
            searchedQuery = nil
            searchTask?.cancel()
            swissTask?.cancel()
            offTask?.cancel()
            searchTask = Task {
                try? await Task.sleep(nanoseconds: 300_000_000)
                guard !Task.isCancelled else { return }
                await search(newValue)
            }
        }
        .modifier(PlanEntrySheets(
            request: plan,
            date: shownPlanDate,
            mealType: mealType,
            showEatingOut: $showPlanEatingOut,
            showNote: $showPlanNote,
            note: $planNote,
            onNote: { planSource(.quick(name: $0, calories: nil)) },
            onPlanned: {
                onPlanned()
                dismiss()
            }
        ))
        .alert(L10n.error, isPresented: .init(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })) {
            Button(L10n.ok, role: .cancel) {}
        } message: {
            if let errorMessage { Text(errorMessage) }
        }
        .toast(message: $toastMessage)
        .task {
            if let initialQuery, !initialQuery.isEmpty {
                query = initialQuery
            }
            if let initialMealType {
                mealType = initialMealType
            }
            if let id = plan?.swapMealId, let swapped = mealPlanRepository.meal(id: id) {
                planDefaultPeople = swapped.people
                planPeople = swapped.people
            }
            loadMealTypes()
            refreshRemaining()
            allRecipes = recipeRepository.recipes()
            refreshFits()
            await loadRecent()
            await loadFavorites()
            refreshFits()
            await loadAll()
        }
        .onChange(of: mealType) {
            refreshFits()
        }
        .onChange(of: currentTab) { _, tab in
            if tab == .all {
                refreshSwiss()
            }
            if tab == .rated {
                Task { await loadRated() }
            }
        }
        .onChange(of: selectedFood?.id) { _, opened in
            if let opened { openedFoodId = opened }
        }
        .onChange(of: connectivity.isOnline) { _, isOnline in
            if isOnline {
                refreshSwiss()
            }
        }
    }

    // MARK: - Header

    @ViewBuilder
    private var header: some View {
        if plan != nil {
            PlanPickerHeader(
                date: Binding(get: { shownPlanDate }, set: { planDate = $0 }),
                mealType: $mealType,
                mealTypes: mealTypes,
                onClose: { dismiss() }
            )
        } else if isLogMode {
            FoodPickerLogHeader(
                mealType: $mealType,
                mealTypes: mealTypes,
                onQuickEntry: { showQuickEntry = true },
                onAIMeal: { showAIMeal = true },
                onClose: { dismiss() }
            )
        } else {
            LedgerScreenHeader(title: L10n.foods) {
                catalogHeaderActions
            }
        }
    }

    @ViewBuilder
    private var catalogHeaderActions: some View {
        if isSelecting {
            Button(L10n.cancel) { endSelection() }
                .buttonStyle(.ledgerQuiet)
        } else {
            catalogActions
        }
    }

    private func title(for tab: PickerTab) -> String {
        switch tab {
        case .recent: L10n.recent
        case .favorites: L10n.favorites
        case .all: isLogMode ? L10n.ledgerAllFoods : L10n.all
        case .recipes: L10n.recipes
        case .rated: L10n.ratingTab
        }
    }

    private var canMerge: Bool {
        date == nil && !appMode.isLocal
    }

    /// Duplicate detection and merging are server-side; food packages work in
    /// both modes. All of it shares one overflow menu, and a single "+" creates
    /// foods and recipes.
    private var catalogActions: some View {
        Group {
            Menu {
                if canMerge {
                    Button {
                        isSelecting = true
                    } label: {
                        Label(L10n.foodsSelect, systemImage: "checkmark.circle")
                    }
                    Button {
                        showDuplicates = true
                    } label: {
                        Label(L10n.foodsDuplicatesViewAll, systemImage: "doc.on.doc")
                    }
                    Divider()
                }
                Button {
                    showShareFoods = true
                } label: {
                    Label(L10n.foodPackageShareFoods, systemImage: "square.and.arrow.up")
                }
                Button {
                    showImportPackage = true
                } label: {
                    Label(L10n.foodPackageImport, systemImage: "square.and.arrow.down")
                }
            } label: {
                LedgerIconGlyph(systemImage: "ellipsis")
            }
            .accessibilityLabel(L10n.more)
            .accessibilityIdentifier("foods.overflow")

            Menu {
                Button {
                    showCreateFood = true
                } label: {
                    Label(L10n.createFood, systemImage: "fork.knife")
                }
                Button {
                    showCreateRecipe = true
                } label: {
                    Label(L10n.createRecipe, systemImage: "book")
                }
            } label: {
                LedgerIconGlyph(systemImage: "plus", tint: Ledger.accent)
            }
            .accessibilityLabel(L10n.create)
        }
    }

    // MARK: - Selection

    /// The server merges up to 20 sources into one keeper.
    private static let maxMergeSelection = 21

    private var selectionActions: some View {
        let count = selectedIds.count
        return LedgerBottomBar {
            VStack(spacing: 8) {
                if count < 2 {
                    Text(L10n.foodsSelectHint)
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                        .multilineTextAlignment(.center)
                }
                HStack(spacing: 10) {
                    Button {
                        shareSelection = ShareSelection(foodIds: selectedIds.sorted())
                    } label: {
                        Label(L10n.foodPackageShare, systemImage: "square.and.arrow.up")
                    }
                    .buttonStyle(.ledgerSecondary)
                    .disabled(count < 1)

                    Button {
                        openMergeForSelection()
                    } label: {
                        Label(
                            count >= 2 ? L10n.foodsMergeSelected(count) : L10n.foodsMergeConfirm,
                            systemImage: "arrow.triangle.merge"
                        )
                    }
                    .buttonStyle(.ledgerPrimaryWide)
                    .disabled(count < 2 || count > Self.maxMergeSelection)
                }
                .controlSize(.large)
            }
        }
    }

    private func endSelection() {
        isSelecting = false
        selectedIds = []
    }

    /// Resolves the selected ids from whichever lists loaded them (the local
    /// store as a fallback for rows paged out since) and opens the review.
    private func openMergeForSelection() {
        let loaded = allFoods + searchResults + recentFoods + favoriteFoods + (ratedFoods ?? [])
        let byId = Dictionary(loaded.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        let foods = selectedIds
            .compactMap { byId[$0] ?? foodRepository.food(id: $0) }
            .sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
        guard foods.count >= 2 else { return }
        mergeCandidates = FoodMergeCandidates(foods: foods)
    }

    /// Rows are logging buttons outside select mode, so the lists only get a
    /// selection binding while it is on; otherwise a long press would leave a
    /// cell selected that the view never knew about.
    private var selection: Binding<Set<String>>? {
        isSelecting ? $selectedIds : nil
    }

    // MARK: - Lists

    /// The catalog, alphabetical and paged in as the user scrolls, until two
    /// characters are typed — then the search takes over: the user's own
    /// foods, the Swiss Food Composition Database, then Open Food Facts, so
    /// this one tab covers both browsing and searching. `List` only
    /// materialises visible rows, and pages keep the backing array bounded for
    /// users with thousands of foods.
    @ViewBuilder
    private var allTab: some View {
        let listsSwiss = !isSelecting && SwissFoodSource.listsGroup(isLogMode: isLogMode, ownListed: searchResults.count)
        let swissShown = listsSwiss ? FoodSearchMerge.swiss(swiss.products, own: searchResults) : []
        // Open Food Facts hits aren't in the user's database yet, so there is
        // nothing to merge them with.
        let showsOff = !isSelecting && (isSearchingOff || offOutcome.showsGroup)
        if query.count < 2 {
            let items = allFoods.filter { matches($0) }
            if items.isEmpty, matchingRecipes.isEmpty {
                if isLoadingMoreAll {
                    LoadingView(message: L10n.loading)
                } else if query.isEmpty {
                    emptyState(L10n.all, message: L10n.noFoodsYet)
                } else {
                    noResultsState
                }
            } else {
                List(selection: selection) {
                    ForEach(items) { food in
                        foodRow(food)
                            .onAppear {
                                if food.id == allFoods.last?.id { loadMoreAll() }
                            }
                    }
                    recipeResults
                    if isLoadingMoreAll {
                        spinnerRow
                    }
                }
                .ledgerList()
            }
        } else if isSearching, searchResults.isEmpty, offOutcome.hits.isEmpty, matchingRecipes.isEmpty,
                  swissShown.isEmpty
        {
            // Results for the previous query stay up while the next one
            // loads, so the list isn't torn down under a finger mid-typing.
            LoadingView(message: L10n.loading)
        } else if searchResults.isEmpty, !showsOff, matchingRecipes.isEmpty, swissShown.isEmpty,
                  !listsSwiss || !swiss.isLoading
        {
            noResultsState
        } else {
            List(selection: selection) {
                ForEach(searchResults) { food in
                    foodRow(food)
                }
                recipeResults
                // Like Open Food Facts below: not the user's own yet, so
                // nothing to select or merge.
                if listsSwiss {
                    swissSection(swissShown)
                }
                if showsOff {
                    openFoodFactsSection
                }
            }
            .ledgerList()
        }
    }

    @ViewBuilder
    private var recentTab: some View {
        let items = recentFoods.filter { matches($0) }
        let shownFits = query.isEmpty && !isSelecting ? fits : []
        if plan != nil, query.isEmpty {
            planRecentList(items)
        } else if items.isEmpty, shownFits.isEmpty {
            if !recentLoaded {
                Color.clear
            } else if query.isEmpty {
                emptyState(L10n.recent, message: L10n.noRecentFoods)
            } else {
                noResultsState
            }
        } else {
            List(selection: selection) {
                if shownFits.isEmpty {
                    ForEach(items) { food in
                        foodRow(food)
                    }
                } else {
                    Section {
                        ForEach(shownFits) { fit in
                            fitRow(fit)
                        }
                    } header: {
                        fitsHeader
                    }
                    if !items.isEmpty {
                        Section {
                            ForEach(items) { food in
                                foodRow(food)
                            }
                        } header: {
                            listHeader(L10n.recent)
                        }
                    }
                }
            }
            .ledgerList()
        }
    }

    /// Recent in plan mode: what is left over first, the recent foods, then the
    /// meals without a food.
    private func planRecentList(_ items: [Food]) -> some View {
        let leftovers = openLeftovers()
        return List {
            if !leftovers.isEmpty {
                Section {
                    ForEach(leftovers) { leftover in
                        PlanLeftoverRow(leftover: leftover) { planLeftover(leftover) }
                    }
                } header: {
                    listHeader(L10n.mealPlanLeftovers)
                }
            }
            if !items.isEmpty {
                Section {
                    ForEach(items) { food in
                        foodRow(food)
                    }
                } header: {
                    listHeader(L10n.recent)
                }
            }
            Section {
                Button {
                    showPlanEatingOut = true
                } label: {
                    LedgerRow(
                        label: L10n.mealPlanEatingOut, value: L10n.mealPlanEstimateCalories, showsDivider: false
                    )
                }
                .buttonStyle(.ledgerPress)
                .ledgerListRow()
                Button {
                    planNote = ""
                    showPlanNote = true
                } label: {
                    LedgerRow(label: L10n.mealPlanNote, value: L10n.mealPlanNoteExample, showsDivider: false)
                }
                .buttonStyle(.ledgerPress)
                .ledgerListRow()
            } header: {
                listHeader(L10n.mealPlanWithoutFood)
            }
        }
        .ledgerList()
    }

    @ViewBuilder
    private var favoritesTab: some View {
        let items = favoriteFoods.filter { matches($0) }
        if items.isEmpty {
            if query.isEmpty {
                emptyState(L10n.favorites, message: L10n.markFavoritesHint)
            } else {
                noResultsState
            }
        } else {
            List(selection: selection) {
                ForEach(items) { food in
                    foodRow(food)
                }
            }
            .ledgerList()
        }
    }

    /// The user's own verdicts, five stars down and by name, with their notes as
    /// the second line. The search field narrows this list only.
    @ViewBuilder
    private var ratedTab: some View {
        if let ratedFoods {
            let groups = Rating.groups(ratedFoods.filter { matches($0) }) { $0.rating }
            if ratedFoods.isEmpty {
                emptyState(L10n.ratingEmptyTitle, message: L10n.ratingEmpty)
            } else if groups.isEmpty {
                LedgerEmptyState(title: L10n.ratingNoMatch(query)) {
                    Button(L10n.ratingSearchAll) { pickedTab = .all }
                        .buttonStyle(.ledgerSecondary)
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.top, 12)
            } else {
                List(selection: selection) {
                    ForEach(groups, id: \.stars) { group in
                        Section {
                            ForEach(group.items) { food in
                                foodRow(food, inRatedList: true)
                            }
                        } header: {
                            ratedHeader(stars: group.stars, count: group.items.count)
                        }
                    }
                }
                .ledgerList()
            }
        } else {
            Color.clear
        }
    }

    private func ratedHeader(stars: Int, count: Int) -> some View {
        LedgerSectionHeader(L10n.ratingStars(stars)) {
            HStack(spacing: 10) {
                RatingStars(stars: stars)
                LedgerSectionTotal("\(count)")
            }
        }
        .padding(.top, 18)
        .padding(.horizontal, Ledger.Metric.screenPadding)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Ledger.ground)
        .listRowInsets(EdgeInsets())
    }

    /// Log food's own recipe list; the search field filters it by name and label.
    @ViewBuilder
    private var recipesTab: some View {
        let recipes = RecipeSearch.matching(allRecipes, query: query)
        if recipes.isEmpty {
            if query.isEmpty {
                emptyState(L10n.recipes, message: L10n.recipeSuggestionsNoRecipesTitle)
            } else {
                noResultsState
            }
        } else {
            List {
                ForEach(recipes) { recipe in
                    recipeRow(recipe)
                }
            }
            .ledgerList()
        }
    }

    private var spinnerRow: some View {
        HStack {
            Spacer()
            ProgressView()
            Spacer()
        }
        .ledgerListRow()
        .listRowSeparator(.hidden)
    }

    private func listHeader(_ title: String) -> some View {
        LedgerSectionHeader(title)
            .padding(.top, 18)
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Ledger.ground)
            .listRowInsets(EdgeInsets())
    }

    private var fitsHeader: some View {
        LedgerSectionHeader(L10n.ledgerFitsTitle) {
            if let remainingCalories {
                Text(L10n.ledgerFitsLeft(MacroFormat.kcal(remainingCalories)))
                    .ledgerType(.meta)
                    .foregroundStyle(Ledger.secondary)
                    .lineLimit(1)
            }
        }
        .padding(.top, 12)
        .padding(.horizontal, Ledger.Metric.screenPadding)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Ledger.ground)
        .listRowInsets(EdgeInsets())
    }

    /// A food opens in place with the proposed amount set; a recipe opens its
    /// log sheet, as in the Recipes tab. The "+" logs the proposed amount.
    @ViewBuilder
    private func fitRow(_ fit: FitSuggestion) -> some View {
        if let food = fit.food, expandedFoodId == "fits:\(fit.id)" {
            FoodPickerExpandedRow(
                food: food,
                servings: $expandedServings,
                remainingCalories: remainingCalories,
                isToday: true,
                isAdding: isAdding,
                onCollapse: { openFit(fit) },
                onAdd: { Task { await addExpanded(food) } }
            )
            .listRowInsets(EdgeInsets(
                top: 4,
                leading: Ledger.Metric.screenPadding - Ledger.Metric.expandedBleed,
                bottom: 4,
                trailing: Ledger.Metric.screenPadding - Ledger.Metric.expandedBleed
            ))
            .listRowBackground(Ledger.ground)
            .listRowSeparator(.hidden)
        } else {
            FoodPickerFitRow(
                fit: fit,
                onOpen: { openFit(fit) },
                onAdd: { Task { await quickLogFit(fit) } }
            )
        }
    }

    private func emptyState(_ title: String, message: String) -> some View {
        LedgerEmptyState(title: title, message: message)
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, 12)
    }

    private var noResultsState: some View {
        emptyState(L10n.noResults, message: "\(L10n.noResults): \"\(query)\"")
    }

    // MARK: - Rows

    /// Recipes only join the quick-add search (opened with a day to log to);
    /// the Foods tab stays foods-only.
    private var matchingRecipes: [Recipe] {
        date == nil ? [] : RecipeSearch.matching(allRecipes, query: query)
    }

    @ViewBuilder
    private var recipeResults: some View {
        let recipes = matchingRecipes
        if !isSelecting, !recipes.isEmpty {
            Section {
                ForEach(recipes) { recipe in
                    recipeRow(recipe)
                }
            } header: {
                listHeader(L10n.recipes)
            }
        }
    }

    @ViewBuilder
    private func recipeRow(_ recipe: Recipe) -> some View {
        if plan != nil, expandedFoodId == "recipe:\(recipe.id)" {
            PlanRecipeExpandedRow(
                recipe: recipe,
                servings: $expandedServings,
                people: $planPeople,
                onCollapse: { toggleExpansion(recipe) },
                onAdd: { planSource(.recipe(recipe.id), servings: expandedServings, people: planPeople) }
            )
            .listRowInsets(EdgeInsets(
                top: 4,
                leading: Ledger.Metric.screenPadding - Ledger.Metric.expandedBleed,
                bottom: 4,
                trailing: Ledger.Metric.screenPadding - Ledger.Metric.expandedBleed
            ))
            .listRowBackground(Ledger.ground)
            .listRowSeparator(.hidden)
        } else {
            collapsedRecipeRow(recipe)
        }
    }

    private func collapsedRecipeRow(_ recipe: Recipe) -> some View {
        HStack(spacing: 4) {
            Button {
                if plan != nil {
                    toggleExpansion(recipe)
                    return
                }
                selectedRecipeServings = nil
                selectedRecipe = recipe
            } label: {
                LedgerFoodRowContent(
                    name: recipe.name,
                    calories: recipe.caloriesPerServing ?? 0,
                    protein: recipe.proteinPerServing ?? 0,
                    carbs: recipe.carbsPerServing ?? 0,
                    fat: recipe.fatPerServing ?? 0,
                    imageUrl: recipe.imageUrl,
                    isFavorite: recipe.isFavorite,
                    rating: recipe.rating
                )
            }
            .buttonStyle(.ledgerPress)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(recipeAccessibilityLabel(recipe))
            .accessibilityAddTraits(.isButton)
            if isLogMode {
                LedgerAddButton(accessibilityLabel: "\(plan == nil ? L10n.log : L10n.mealPlanAdd) \(recipe.name)") {
                    if plan != nil {
                        planSource(.recipe(recipe.id))
                        return
                    }
                    selectedRecipeServings = nil
                    selectedRecipe = recipe
                }
                .padding(.trailing, -10)
            }
        }
        .ledgerListRow()
    }

    private func recipeAccessibilityLabel(_ recipe: Recipe) -> String {
        var parts = [L10n.recipe, recipe.name]
        if let calories = recipe.caloriesPerServing { parts.append("\(Int(calories)) cal") }
        if recipe.isFavorite { parts.append(L10n.favorite) }
        if let stars = Rating.stars(recipe.rating) { parts.append(L10n.ratingSpoken(stars)) }
        return parts.joined(separator: ", ")
    }

    /// The Swiss Food Composition Database between the user's own foods and
    /// Open Food Facts, with its source under the rows. While it loads, or
    /// when it could not answer, a quiet line takes the rows' place; without
    /// rows or a line (Local mode, offline, an older server) there is no group.
    @ViewBuilder
    private func swissSection(_ products: [SwissFoodProduct]) -> some View {
        let status = swissStatus(shown: products)
        if !products.isEmpty || status != nil {
            Section {
                ForEach(products) { product in
                    SwissFoodPickerRow(
                        product: product,
                        isLogMode: isLogMode,
                        isAdding: adoptingSwissIds.contains(product.id),
                        onOpen: { openSwiss(product) },
                        onAdd: { quickLogSwiss(product) },
                        onDetails: { swissDetail = product }
                    )
                }
                if let status {
                    FoodSourceStatusRow(text: status)
                }
                if let first = products.first {
                    SwissFoodAttribution(source: first.sourceName, url: SwissFoodSource.url(first.sourceUrl))
                        .ledgerListRow(top: 4)
                        .listRowSeparator(.hidden)
                }
            } header: {
                listHeader(L10n.swissFoodsSection)
            }
        }
    }

    private func swissStatus(shown products: [SwissFoodProduct]) -> String? {
        guard products.isEmpty else { return nil }
        if swiss.isLoading { return L10n.swissFoodsSearching }
        return swiss.outcome == .unavailable ? L10n.swissFoodsUnavailable : nil
    }

    /// The Open Food Facts group: a spinner while it waits or searches, then
    /// its hits, or a quiet line when it could not answer.
    private var openFoodFactsSection: some View {
        Section {
            if isSearchingOff {
                spinnerRow
            } else if offOutcome == .unavailable {
                FoodSourceStatusRow(text: L10n.openFoodFactsUnavailable)
            } else {
                ForEach(offOutcome.hits) { hit in
                    openFoodFactsRow(hit)
                }
            }
        } header: {
            listHeader(L10n.openFoodFacts)
        }
    }

    /// An Open Food Facts hit is copied into the user's database on tap and
    /// then logged like any own food, mirroring the barcode scanner.
    private func openFoodFactsRow(_ hit: BissbilanzAPI.OpenFoodFactsSearchHit) -> some View {
        Button {
            Task { await addFromOpenFoodFacts(hit) }
        } label: {
            LedgerFoodRowContent(
                name: hit.name,
                brand: hit.brand,
                calories: hit.calories,
                protein: hit.protein,
                carbs: hit.carbs,
                fat: hit.fat,
                imageUrl: hit.imageUrl
            )
        }
        .buttonStyle(.ledgerPress)
        .disabled(isResolvingOff)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(openFoodFactsAccessibilityLabel(hit))
        .accessibilityAddTraits(.isButton)
        .ledgerListRow()
    }

    private func openFoodFactsAccessibilityLabel(_ hit: BissbilanzAPI.OpenFoodFactsSearchHit) -> String {
        var parts = [hit.name]
        if let brand = hit.brand, !brand.isEmpty { parts.append(brand) }
        parts.append(MacroSpokenSummary.macros(calories: hit.calories, protein: hit.protein, carbs: hit.carbs, fat: hit.fat))
        return parts.joined(separator: ", ")
    }

    /// While selecting, a row is just its content: the list's own selection
    /// handles taps, and the log button and context menu would compete with it.
    @ViewBuilder
    private func foodRow(_ food: Food, inRatedList: Bool = false) -> some View {
        if isSelecting {
            rowContent(food, inRatedList: inRatedList)
                .contentShape(Rectangle())
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(foodAccessibilityLabel(food, inRatedList: inRatedList))
                .ledgerListRow()
        } else if isLogMode, expandedFoodId == food.id {
            FoodPickerExpandedRow(
                food: food,
                servings: $expandedServings,
                remainingCalories: plan == nil ? remainingCalories : nil,
                isToday: date == DateFormatting.today,
                isAdding: isAdding,
                onCollapse: { toggleExpansion(food) },
                onAdd: { Task { await addExpanded(food) } },
                people: plan == nil ? nil : $planPeople
            )
            .contextMenu { foodContextMenu(food) }
            .listRowInsets(EdgeInsets(
                top: 4,
                leading: Ledger.Metric.screenPadding - Ledger.Metric.expandedBleed,
                bottom: 4,
                trailing: Ledger.Metric.screenPadding - Ledger.Metric.expandedBleed
            ))
            .listRowBackground(Ledger.ground)
            .listRowSeparator(.hidden)
        } else {
            actionableFoodRow(food, inRatedList: inRatedList)
        }
    }

    private func rowContent(_ food: Food, inRatedList: Bool) -> some View {
        LedgerFoodRowContent(
            name: food.name,
            brand: food.brand,
            calories: food.calories,
            protein: food.protein,
            carbs: food.carbs,
            fat: food.fat,
            imageUrl: food.imageUrl,
            isFavorite: food.isFavorite,
            rating: inRatedList ? nil : food.rating,
            note: inRatedList ? food.ratingNote : nil
        )
    }

    /// The row and its context menu are one button with a full-width hit
    /// shape; in Log food a tap opens the row in place and the accent "+"
    /// adds one serving. In the catalog a tap opens the log form.
    private func actionableFoodRow(_ food: Food, inRatedList: Bool) -> some View {
        HStack(spacing: 4) {
            Button {
                if isLogMode {
                    toggleExpansion(food)
                } else {
                    selectedFood = food
                }
            } label: {
                rowContent(food, inRatedList: inRatedList)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.ledgerPress)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(foodAccessibilityLabel(food, inRatedList: inRatedList))
            .accessibilityAddTraits(.isButton)
            .contextMenu { foodContextMenu(food) }

            if isLogMode {
                LedgerAddButton(accessibilityLabel: L10n.quickLogFoodAccessibility(food.name)) {
                    Task { await quickLogFood(food) }
                }
                .padding(.trailing, -10)
            }
        }
        .ledgerListRow()
    }

    /// A bare long-press used to jump straight into editing, which gave no
    /// hint that tap and long-press did different things. A context menu
    /// names both actions instead. Sheets open on the next main-actor turn:
    /// the action runs while the menu is still animating away, and a
    /// presentation started then can be dropped.
    @ViewBuilder
    private func foodContextMenu(_ food: Food) -> some View {
        if plan == nil {
            Button {
                Task { selectedFood = food }
            } label: {
                Label(isLogMode ? L10n.ledgerLogWithDetails : L10n.logFood, systemImage: "plus.circle")
            }
        }
        Button {
            Task { editingFood = food }
        } label: {
            Label(L10n.editFood, systemImage: "pencil")
        }
        Button {
            Task { await toggleFavorite(food) }
        } label: {
            Label(
                food.isFavorite ? L10n.removeFromFavorites : L10n.addToFavorites,
                systemImage: food.isFavorite ? "heart.slash" : "heart"
            )
        }
        if canMerge {
            Button {
                selectedIds = [food.id]
                isSelecting = true
            } label: {
                Label(L10n.foodsSelect, systemImage: "checkmark.circle")
            }
        }
    }

    private func foodAccessibilityLabel(_ food: Food, inRatedList: Bool) -> String {
        var parts = [food.name]
        if let brand = food.brand { parts.append(brand) }
        parts.append(MacroSpokenSummary.macros(calories: food.calories, protein: food.protein, carbs: food.carbs, fat: food.fat))
        if food.isFavorite { parts.append(L10n.favorite) }
        if let stars = Rating.stars(food.rating) { parts.append(L10n.ratingSpoken(stars)) }
        if inRatedList, let note = Rating.note(food.ratingNote) { parts.append(note) }
        return parts.joined(separator: ", ")
    }

    // MARK: - In-place logging

    private func toggleExpansion(_ food: Food) {
        withAnimation(reduceMotion ? nil : .snappy(duration: 0.25)) {
            if expandedFoodId == food.id {
                expandedFoodId = nil
            } else {
                expandedServings = 1
                planPeople = planDefaultPeople
                expandedFoodId = food.id
            }
        }
        refreshRemaining()
    }

    private func toggleExpansion(_ recipe: Recipe) {
        let key = "recipe:\(recipe.id)"
        withAnimation(reduceMotion ? nil : .snappy(duration: 0.25)) {
            if expandedFoodId == key {
                expandedFoodId = nil
            } else {
                expandedServings = 1
                planPeople = planDefaultPeople
                expandedFoodId = key
            }
        }
    }

    // MARK: - Plan mode

    private func openLeftovers() -> [PlanLeftover] {
        let meals = mealPlanRepository.mealsAround(shownPlanDate)
        let open = (try? MealPlanRules.openLeftovers(meals: meals, date: shownPlanDate)) ?? []
        let byId = Dictionary(meals.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        return open.filter { $0.mealId != plan?.swapMealId }.compactMap { leftover in
            byId[leftover.mealId].map { PlanLeftover(meal: $0, servings: leftover.servings) }
        }
    }

    private func planLeftover(_ leftover: PlanLeftover) {
        guard let source = leftover.source else { return }
        planSource(source, servings: min(1, leftover.servings), leftoverOfId: leftover.meal.id)
    }

    private func planSource(
        _ source: PlannedMealSource,
        servings: Double = 1,
        people: Int? = nil,
        leftoverOfId: String? = nil
    ) {
        guard let plan else { return }
        do {
            try mealPlanRepository.plan(
                source, request: plan, mealType: mealType, date: shownPlanDate, servings: servings, people: people,
                leftoverOfId: leftoverOfId
            )
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            onPlanned()
            dismiss()
        } catch {
            ErrorReporter.capture(error, context: ["operation": "FoodSearchView.planSource"])
            errorMessage = L10n.mealPlanSaveFailed
        }
    }

    private func addExpanded(_ food: Food) async {
        guard let date, !isAdding else { return }
        if plan != nil {
            planSource(.food(food.id), servings: expandedServings, people: planPeople)
            return
        }
        isAdding = true
        defer { isAdding = false }
        let entry = EntryCreate(foodId: food.id, mealType: mealType, servings: expandedServings, date: date)
        do {
            try await entryRepository.createEntry(entry, food: food)
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            toastMessage = "\(food.name) \(L10n.logged)"
            withAnimation(reduceMotion ? nil : .snappy(duration: 0.25)) {
                expandedFoodId = nil
            }
            refreshRemaining()
            refreshFits()
        } catch {
            UINotificationFeedbackGenerator().notificationOccurred(.error)
            toastMessage = L10n.failedToLog
        }
    }

    private func quickLogFood(_ food: Food) async {
        guard let date else { return }
        if plan != nil {
            planSource(.food(food.id))
            return
        }
        let entry = EntryCreate(foodId: food.id, mealType: mealType, servings: 1, date: date)
        do {
            try await entryRepository.createEntry(entry, food: food)
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            toastMessage = "\(food.name) \(L10n.logged)"
            refreshRemaining()
            refreshFits()
        } catch {
            UINotificationFeedbackGenerator().notificationOccurred(.error)
            toastMessage = L10n.failedToLog
        }
    }

    private func openFit(_ fit: FitSuggestion) {
        guard fit.food != nil else {
            selectedRecipeServings = fit.suggestion.servings
            selectedRecipe = fit.recipe
            return
        }
        let key = "fits:\(fit.id)"
        withAnimation(reduceMotion ? nil : .snappy(duration: 0.25)) {
            if expandedFoodId == key {
                expandedFoodId = nil
            } else {
                expandedServings = fit.suggestion.servings
                expandedFoodId = key
            }
        }
        refreshRemaining()
    }

    private func quickLogFit(_ fit: FitSuggestion) async {
        guard let date, let entry = fit.entry(mealType: mealType, date: date) else { return }
        do {
            if let food = fit.food {
                try await entryRepository.createEntry(entry, food: food)
            } else if let recipe = fit.recipe {
                try await entryRepository.createEntry(entry, recipe: recipe)
            }
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            toastMessage = "\(fit.name) \(L10n.logged)"
            refreshRemaining()
            refreshFits()
        } catch {
            UINotificationFeedbackGenerator().notificationOccurred(.error)
            toastMessage = L10n.failedToLog
        }
    }

    /// Recomputes "Fits what's left" for the day and meal Log food is on, from
    /// recents, favourites and the last 90 days of this device's diary (read,
    /// with the foods it names, off the main actor). Nothing for another day,
    /// and nothing without calorie goals (no stand-in goals here).
    private func refreshFits() {
        fitsTask?.cancel()
        guard plan == nil, let date, date == DateFormatting.today else {
            fits = []
            return
        }
        let container = modelContext.container
        fitsTask = Task {
            let history = await LoggedAmountsReader.read(
                container: container,
                from: BudgetSuggestions.historyStart(date) ?? date,
                to: date
            )
            guard !Task.isCancelled else { return }
            let loggedRecipes = Set(history.amounts.compactMap(\.recipeId))
            let foods = recentFoods + favoriteFoods + history.foods
            let recipes = allRecipes.filter(\.isFavorite) + allRecipes.filter { loggedRecipes.contains($0.id) }
            fits = BudgetSuggestions.fits(
                date: date,
                today: DateFormatting.today,
                goals: goalsRepository.goals(),
                activityCalories: entryRepository.dayProperties(date: date)?.activityCalories,
                preferences: preferencesRepository.preferences() ?? .defaults,
                dayEntries: entryRepository.entries(date: date),
                mealType: mealType,
                foods: foods,
                recipes: recipes,
                history: history.amounts
            )
        }
    }

    /// The day's (activity-adjusted) calorie goal minus what is logged, the
    /// same budget the dashboard headline shows.
    private func refreshRemaining() {
        guard let date else { return }
        let goals = goalsRepository.goals() ?? .defaults
        let preferences = preferencesRepository.preferences() ?? .defaults
        let adjusted = adjustGoalsForActivity(
            goals: goals,
            activityCalories: entryRepository.dayProperties(date: date)?.activityCalories,
            enabled: preferences.activityGoalAdjustment,
            creditPercent: preferences.activityCreditPercent
        )
        let eaten = entryRepository.entries(date: date).reduce(0) { $0 + $1.totalCalories }
        remainingCalories = adjusted.goals.calorieGoal - eaten
    }

    /// Learned from the log like the log form's picker; the current choice is
    /// kept even when it predates the window the list is learned from.
    private func loadMealTypes() {
        guard isLogMode else { return }
        var types = WidgetSnapshotWriter.mealTypes(context: modelContext)
        if !types.contains(mealType) {
            types.append(mealType)
        }
        mealTypes = types
    }

    // MARK: - Data

    /// The search field's keyboard survives a sheet's presentation and pops
    /// back up over the results when it closes — drop first responder so the
    /// list (and the field itself) stays readable. Deferred a tick: resigning
    /// inside onDismiss forces a layout pass while SwiftUI is still updating
    /// the presentation, which trips the exclusivity check (BISSBILANZ-47).
    private func resignSearchKeyboard() {
        DispatchQueue.main.async {
            UIApplication.shared.sendAction(
                #selector(UIResponder.resignFirstResponder),
                to: nil,
                from: nil,
                for: nil
            )
        }
    }

    private func addFromOpenFoodFacts(_ hit: BissbilanzAPI.OpenFoodFactsSearchHit) async {
        guard !isResolvingOff else { return }
        isResolvingOff = true
        defer { isResolvingOff = false }
        do {
            guard let food = try await foodRepository.findOrCreateFromOpenFoodFacts(barcode: hit.barcode) else {
                errorMessage = L10n.openFoodFactsAddFailed
                return
            }
            if plan != nil {
                planSource(.food(food.id))
                return
            }
            selectedFood = food
        } catch {
            ErrorReporter.captureWarning("Open Food Facts food resolution failed", context: ["reason": ErrorReporter.reason(for: error)])
            errorMessage = L10n.openFoodFactsAddFailed
        }
    }

    /// The shared search field filters the Recent/Favorites lists too — typing
    /// here narrows whichever tab is showing, not just the Search tab.
    private func matches(_ food: Food) -> Bool {
        if query.isEmpty || food.name.localizedCaseInsensitiveContains(query) { return true }
        if let label = LabelNormalizer.normalize(query), food.labels?.contains(label) == true { return true }
        return food.brand?.localizedCaseInsensitiveContains(query) ?? false
    }

    private func toggleFavorite(_ food: Food) async {
        do {
            let updated = try await foodRepository.toggleFavorite(foodId: food.id, isFavorite: !food.isFavorite)
            foodUpdated(updated)
            await loadFavorites()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    /// Reflects an edit back into whichever list(s) currently show this food.
    private func foodUpdated(_ updated: Food) {
        for index in searchResults.indices where searchResults[index].id == updated.id {
            searchResults[index] = updated
        }
        for index in allFoods.indices where allFoods[index].id == updated.id {
            allFoods[index] = updated
        }
        for index in recentFoods.indices where recentFoods[index].id == updated.id {
            recentFoods[index] = updated
        }
        for index in favoriteFoods.indices where favoriteFoods[index].id == updated.id {
            favoriteFoods[index] = updated
        }
        refreshFits()
        if ratedFoods != nil {
            Task { await loadRated() }
        }
    }

    /// The log form's detail link leads to the food's rating and favourite: the
    /// lists show what was changed there, or drop a food deleted there.
    private func refreshOpenedFood() async {
        guard let id = openedFoodId else { return }
        openedFoodId = nil
        if let food = foodRepository.food(id: id) {
            foodUpdated(food)
        } else if ratedFoods != nil {
            await loadRated()
        }
    }

    private func loadRated() async {
        ratedFoods = await RatedFoodsReader.read(container: modelContext.container)
    }

    /// The debounce checks `Task.isCancelled` before calling this, but never
    /// again once the await is under way. Cancellation surfaces through
    /// URLSession as a thrown error, which `searchFoods` turns into a local
    /// fallback or an empty array — so a superseded search used to clear the
    /// list and stop the spinner while the current one was still running (the
    /// "No results" flash mid-typing). Only the search for the query still in
    /// the field writes back (`OwnFoodSearch`).
    ///
    /// Signed in and online, the server's answer is the list of own foods, as
    /// on Android: until it is in, the previous list stays up with the loading
    /// state. The store is read beside it (off the main actor) only for the
    /// rows still waiting to upload, which go below the server's
    /// (`FoodRepository.listedServerFoods`, `waitingStoreFoods`). Offline, in
    /// Local mode and when the server fails, the store's rows are the list.
    private func search(_ query: String) async {
        guard query.count >= 2 else {
            searchResults = []
            offOutcome = .absent
            // A superseded search no longer clears this, so the query dropping
            // below the minimum length has to.
            isSearching = false
            isSearchingOff = false
            offTask?.cancel()
            swiss.clear()
            return
        }
        isSearching = true
        let repository = foodRepository
        let queued = repository.queuedFoodIds()
        var server: (@Sendable () async -> [Food]?)?
        if !appMode.isLocal, connectivity.isOnline {
            server = { await repository.searchServerFoods(query: query) }
        }
        await ownSearch.run(
            server: server,
            device: { await repository.searchStore(query) },
            isCurrent: { query == self.query },
            listed: { repository.listedServerFoods($0, queuedBefore: queued) },
            waiting: { repository.waitingStoreFoods($0, listed: $1, queuedBefore: queued) },
            list: { listOwnFoods($0, for: query) },
            append: { searchResults += $0 }
        )
    }

    /// The own foods of the search for `query`, set once per search. The Swiss
    /// group and the Open Food Facts fallback are asked here, once, on the
    /// count of own foods it lists; their answers go below them.
    private func listOwnFoods(_ foods: [Food], for query: String) {
        searchResults = foods
        searchedQuery = query
        isSearching = false
        searchSwiss(query, ownCount: foods.count)
        searchOpenFoodFactsFallback(query, ownCount: foods.count)
    }

    /// Mirrors the web FoodPicker: only fall back to Open Food Facts when the
    /// user's own database has few matches, and only once typing has paused
    /// (`OpenFoodFactsSearchRule`). More typing cancels the wait.
    private func searchOpenFoodFactsFallback(_ query: String, ownCount: Int) {
        offTask?.cancel()
        offOutcome = .absent
        guard OpenFoodFactsSearchRule.shouldSearch(query: query, isOnline: connectivity.isOnline, ownMatches: ownCount)
        else {
            isSearchingOff = false
            return
        }
        isSearchingOff = true
        let repository = foodRepository
        let pauseEnd = typedAt.advanced(by: OpenFoodFactsSearchRule.typingPause)
        offTask = Task {
            try? await Task.sleep(until: pauseEnd, clock: .continuous)
            guard !Task.isCancelled, query == self.query else { return }
            let outcome = await repository.searchOpenFoodFacts(query: query)
            guard !Task.isCancelled, query == self.query else { return }
            offOutcome = outcome
            isSearchingOff = false
        }
    }

    /// Asks the Swiss database for the query in the field (`SwissFoodSource.shouldSearch`).
    private func searchSwiss(_ query: String, ownCount: Int) {
        swissTask?.cancel()
        guard SwissFoodSource.shouldSearch(
            query: query,
            isLocalMode: appMode.isLocal,
            isOnline: connectivity.isOnline,
            isLogMode: isLogMode,
            showsGroup: currentTab == .all,
            ownMatches: ownCount
        ) else {
            swiss.clear()
            return
        }
        let language = SwissFoodSource.language(L10n.currentLocale)
        let repository = foodRepository
        let results = swiss
        swissTask = Task {
            await results.load(for: query) { await repository.searchSwissFoods(query: query, language: language) }
        }
    }

    /// Asks again when the group has no answer for the query in the field:
    /// on switching to All (another tab does not ask), and when the device is
    /// back online. A query still waiting for its search is left to it.
    private func refreshSwiss() {
        guard query == searchedQuery, swiss.needsSearch(for: query) else { return }
        searchSwiss(query, ownCount: searchResults.count)
    }

    private func openSwiss(_ product: SwissFoodProduct) {
        if plan != nil {
            quickLogSwiss(product)
        } else if isLogMode {
            swissDetail = product
        } else {
            swissTemplate = product
        }
    }

    /// The row's "+": marked as adding before anything else runs, so a second
    /// tap in the same frame finds it busy instead of adding it twice.
    private func quickLogSwiss(_ product: SwissFoodProduct) {
        guard adoptingSwissIds.insert(product.id).inserted else { return }
        Task {
            defer { adoptingSwissIds.remove(product.id) }
            if let failure = await logSwiss(product, servings: 1) {
                UINotificationFeedbackGenerator().notificationOccurred(.error)
                toastMessage = failure
            }
        }
    }

    /// The page's log button: its row shows it busy too, unless the row's
    /// "+" already does.
    private func logSwissFromDetail(_ product: SwissFoodProduct, servings: Double) async -> String? {
        let marked = adoptingSwissIds.insert(product.id).inserted
        defer {
            if marked { adoptingSwissIds.remove(product.id) }
        }
        return await logSwiss(product, servings: servings)
    }

    /// Makes the Swiss food the user's own (one request, shared with any
    /// adoption of it still running), then logs the amount picked on it like
    /// any own food. Nil when both worked, else what to tell the user.
    private func logSwiss(_ product: SwissFoodProduct, servings: Double) async -> String? {
        guard let date else { return L10n.failedToLog }
        let food: Food
        do {
            food = try await foodRepository.adoptSwissFood(product)
        } catch {
            return SwissFoodFailure.adoptionMessage(for: error)
        }
        swissFoodAdopted(food)
        if plan != nil {
            planSource(.food(food.id), servings: SwissFoodSource.servings(servings, of: product.food, as: food))
            return nil
        }
        do {
            let amount = SwissFoodSource.servings(servings, of: product.food, as: food)
            let entry = EntryCreate(foodId: food.id, mealType: mealType, servings: amount, date: date)
            try await entryRepository.createEntry(entry, food: food)
        } catch {
            ErrorReporter.capture(error, context: ["operation": "FoodSearchView.logSwiss"])
            return L10n.failedToLog
        }
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        toastMessage = "\(food.name) \(L10n.logged)"
        refreshRemaining()
        refreshFits()
        return nil
    }

    /// An adopted Swiss food joins the user's own foods of the search, which
    /// also takes its Swiss row away.
    private func swissFoodAdopted(_ food: Food) {
        guard !searchResults.contains(where: { $0.id == food.id }) else { return }
        searchResults.append(food)
    }

    private func swissFoodCreated(_ food: Food) {
        swissFoodAdopted(food)
        Task {
            await loadAll()
            await loadRecent()
        }
    }

    private static let allPageSize = 50

    /// Swaps the first page in once it has loaded instead of emptying the list
    /// first, which tore every row down (and any tap in flight) on a refresh.
    private func loadAll() async {
        allFoodsTask?.cancel()
        isLoadingMoreAll = true
        defer { isLoadingMoreAll = false }
        let page = await foodRepository.foodsPage(limit: Self.allPageSize, offset: 0)
        guard !Task.isCancelled else { return }
        allFoods = page
        allFoodsOffset = page.count
        canLoadMoreAll = page.count == Self.allPageSize
    }

    private func loadMoreAll() {
        guard !isLoadingMoreAll, canLoadMoreAll else { return }
        allFoodsTask = Task { await fetchNextAllPage() }
    }

    private func fetchNextAllPage() async {
        isLoadingMoreAll = true
        defer { isLoadingMoreAll = false }
        let page = await foodRepository.foodsPage(limit: Self.allPageSize, offset: allFoodsOffset)
        guard !Task.isCancelled else { return }
        let known = Set(allFoods.map(\.id))
        allFoods += page.filter { !known.contains($0.id) }
        allFoodsOffset += page.count
        canLoadMoreAll = page.count == Self.allPageSize
    }

    private func loadRecent() async {
        recentFoods = await foodRepository.localRecentFoods()
        recentLoaded = true
        recentFoods = await foodRepository.refreshRecentFoods()
    }

    private func loadFavorites() async {
        favoriteFoods = foodRepository.favorites()
        do {
            try await foodRepository.refreshFavorites()
            favoriteFoods = foodRepository.favorites()
        } catch {
            if favoriteFoods.isEmpty {
                errorMessage = error.localizedDescription
            }
        }
    }
}

// MARK: - Pieces

/// "LOG TO" over the meal as a menu title; quick entry and the AI estimate in
/// the overflow; Close.
private struct FoodPickerLogHeader: View {
    @Binding var mealType: String
    let mealTypes: [String]
    let onQuickEntry: () -> Void
    let onAIMeal: () -> Void
    let onClose: () -> Void

    var body: some View {
        LedgerScreenHeader(eyebrow: L10n.ledgerLogTo) {
            Menu {
                Picker(L10n.meal, selection: $mealType) {
                    ForEach(mealTypes, id: \.self) { meal in
                        Text(L10n.mealName(meal)).tag(meal)
                    }
                }
            } label: {
                HStack(spacing: 6) {
                    LedgerTitle(L10n.mealName(mealType))
                    Image(systemName: "chevron.down")
                        .font(.ledger(.subheadline, weight: .semibold))
                        .foregroundStyle(Ledger.ink)
                        .accessibilityHidden(true)
                }
                .frame(minHeight: 32)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(L10n.meal)
            .accessibilityValue(L10n.mealName(mealType))
        } trailing: {
            Menu {
                Button(action: onQuickEntry) {
                    Label(L10n.quickEntry, systemImage: "bolt")
                }
                Button(action: onAIMeal) {
                    Label(L10n.aiMealEstimate, systemImage: "sparkles")
                }
            } label: {
                LedgerIconGlyph(systemImage: "ellipsis")
            }
            .accessibilityLabel(L10n.more)
            Button(L10n.close, action: onClose)
                .buttonStyle(.ledgerQuiet)
        }
    }
}

/// The outlined search field, with the solid ink scanner button beside it in
/// Log food.
private struct FoodPickerSearchRow: View {
    @Binding var query: String
    let showsScanner: Bool
    let onScan: () -> Void

    @ScaledMetric(relativeTo: .body) private var scannerSize: CGFloat = Ledger.Metric.fieldHeight
    @ScaledMetric(relativeTo: .body) private var glyph: CGFloat = 20

    var body: some View {
        HStack(spacing: 10) {
            LedgerFieldChrome(systemImage: "magnifyingglass") {
                HStack(spacing: 6) {
                    TextField(L10n.searchFoods, text: $query)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .submitLabel(.search)
                        .accessibilityIdentifier("foodSearch.field")
                    if !query.isEmpty {
                        Button {
                            query = ""
                        } label: {
                            Image(systemName: "xmark.circle.fill")
                                .foregroundStyle(Ledger.tertiary)
                                .frame(minWidth: 32, minHeight: 32)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.ledgerPress)
                        .accessibilityLabel(L10n.ledgerClearSearch)
                    }
                }
            }
            if showsScanner {
                Button(action: onScan) {
                    Image(systemName: "barcode")
                        .font(.system(size: glyph, weight: .medium))
                        .foregroundStyle(Ledger.onInk)
                        .frame(width: scannerSize, height: scannerSize)
                        .background(Ledger.ink, in: RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
                        .contentShape(Rectangle())
                }
                .buttonStyle(.ledgerPress)
                .accessibilityLabel(L10n.scanBarcode)
            }
        }
    }
}

/// The tapped Log food row, opened in place: name and brand · serving, the
/// calories in accent, the stepper beside "Add 225 g", and a mono line with the
/// macros and what the entry leaves of the day's calories.
private struct FoodPickerExpandedRow: View {
    let food: Food
    @Binding var servings: Double
    let remainingCalories: Double?
    let isToday: Bool
    let isAdding: Bool
    let onCollapse: () -> Void
    let onAdd: () -> Void
    /// Set in plan mode: who eats, and the button plans instead of adding.
    var people: Binding<Int>?

    private static let step = 0.25
    private static let range = 0.25 ... 100.0
    private static let typedRange = 0.01 ... 100.0

    private var amount: String {
        "\(MacroFormat.nutrient(food.servingSize * servings)) \(food.servingUnit.displayName)"
    }

    private var servingLine: String {
        let serving = "\(MacroFormat.nutrient(food.servingSize)) \(food.servingUnit.displayName)"
        return [food.brand, serving].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " \u{00B7} ")
    }

    private var metaLine: String {
        var line = LedgerMacroLine.macros(
            protein: food.protein * servings,
            carbs: food.carbs * servings,
            fat: food.fat * servings
        )
        if let remainingCalories {
            let after = remainingCalories - food.calories * servings
            let figure = after < 0 ? "\u{2212}\(MacroFormat.kcal(-after))" : MacroFormat.kcal(after)
            line += " \u{00B7} " + (isToday ? L10n.ledgerLeavesToday(figure) : L10n.ledgerLeavesThatDay(figure))
        }
        return line
    }

    var body: some View {
        LedgerExpandedRow(bleeds: false) {
            Button(action: onCollapse) {
                HStack(alignment: .top, spacing: 12) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(food.name)
                            .ledgerType(.bodyStrong)
                            .foregroundStyle(Ledger.ink)
                        Text(servingLine)
                            .ledgerType(.label)
                            .foregroundStyle(Ledger.secondary)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    Text(MacroFormat.kcal(food.calories * servings))
                        .ledgerType(.valueLarge)
                        .foregroundStyle(Ledger.accent)
                        .contentTransition(.numericText())
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.ledgerPress)
            .accessibilityElement(children: .combine)
            .accessibilityHint(L10n.collapse)

            HStack(spacing: 10) {
                LedgerStepper(
                    value: "\(MacroFormat.servings(servings)) \u{00D7}",
                    accessibilityLabel: L10n.servings,
                    accessibilityValue: MacroFormat.servings(servings),
                    canDecrement: servings > Self.range.lowerBound,
                    canIncrement: servings < Self.range.upperBound,
                    onDecrement: { step(by: -Self.step) },
                    onIncrement: { step(by: Self.step) },
                    entry: LedgerStepperEntry(number: MacroFormat.servings(servings), suffix: "\u{00D7}") { amount in
                        servings = min(max(amount, Self.typedRange.lowerBound), Self.typedRange.upperBound)
                    }
                )
                Button(people == nil ? L10n.ledgerAddAmount(amount) : L10n.mealPlanAdd, action: onAdd)
                    .buttonStyle(.ledgerPrimaryWide)
                    .disabled(isAdding)
            }

            if let people {
                PlanPeopleRow(people: people)
            }

            Text(metaLine)
                .ledgerType(.meta)
                .foregroundStyle(Ledger.secondary)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func step(by delta: Double) {
        let next = ((servings + delta) / Self.step).rounded() * Self.step
        servings = min(max(next, Self.range.lowerBound), Self.range.upperBound)
    }
}

/// A "Fits what's left" row: the name over the proposed amount and the gap it
/// closes most, the calories of that amount, and the accent "+" that logs it.
private struct FoodPickerFitRow: View {
    let fit: FitSuggestion
    let onOpen: () -> Void
    let onAdd: () -> Void

    var body: some View {
        HStack(spacing: 4) {
            Button(action: onOpen) {
                LedgerFoodRowContent(
                    name: fit.name,
                    brand: fit.food?.brand,
                    calories: fit.suggestion.macros.calories,
                    protein: fit.suggestion.macros.protein,
                    carbs: fit.suggestion.macros.carbs,
                    fat: fit.suggestion.macros.fat,
                    imageUrl: fit.food?.imageUrl ?? fit.recipe?.imageUrl,
                    meta: fit.caption
                )
                .contentShape(Rectangle())
            }
            .buttonStyle(.ledgerPress)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(fit.name), \(fit.caption), \(MacroFormat.kcal(fit.suggestion.macros.calories)) kcal")
            .accessibilityAddTraits(.isButton)

            LedgerAddButton(accessibilityLabel: L10n.ledgerFitsAdd(fit.amount, name: fit.name), action: onAdd)
                .padding(.trailing, -10)
        }
        .ledgerListRow()
    }
}

/// The picker's sheets and pushes, kept out of the view's own body.
private struct FoodPickerSheets: ViewModifier {
    let date: String?
    @Binding var selectedFood: Food?
    @Binding var selectedRecipe: Recipe?
    let recipeServings: Double?
    @Binding var editingFood: Food?
    @Binding var showCreateFood: Bool
    @Binding var showCreateRecipe: Bool
    @Binding var showShareFoods: Bool
    @Binding var shareSelection: FoodSearchView.ShareSelection?
    @Binding var showImportPackage: Bool
    @Binding var showDuplicates: Bool
    @Binding var showScanner: Bool
    @Binding var showQuickEntry: Bool
    @Binding var showAIMeal: Bool
    @Binding var toastMessage: String?
    let onSheetDismissed: () -> Void
    let onFoodUpdated: (Food) -> Void
    let onFoodCreated: () -> Void
    let onLogged: () -> Void

    private var logDate: String {
        date ?? DateFormatting.today
    }

    func body(content: Content) -> some View {
        content
            .sheet(item: $selectedFood, onDismiss: {
                onSheetDismissed()
                onLogged()
            }) { food in
                LogFoodSheet(food: food, date: logDate, showsDetailsLink: true)
                    .ledgerSheet()
            }
            .sheet(item: $selectedRecipe, onDismiss: {
                onSheetDismissed()
                onLogged()
            }) { recipe in
                LogRecipeSheet(recipe: recipe, date: logDate, initialServings: recipeServings) {
                    toastMessage = "\(recipe.name) \(L10n.logged)"
                }
                .ledgerSheet()
            }
            .sheet(item: $editingFood) { food in
                FoodEditSheet(food: food) { updated in
                    onFoodUpdated(updated)
                }
                .ledgerSheet()
            }
            .sheet(isPresented: $showCreateFood) {
                FoodEditSheet { _ in
                    onFoodCreated()
                }
                .ledgerSheet()
            }
            .sheet(isPresented: $showShareFoods) {
                FoodPackageExportView()
                    .ledgerSheet()
            }
            .sheet(item: $shareSelection) { selection in
                FoodPackageExportView(foodIds: selection.foodIds)
                    .ledgerSheet()
            }
            .navigationDestination(isPresented: $showImportPackage) {
                FoodPackageImportView()
            }
            .navigationDestination(isPresented: $showDuplicates) {
                FoodDuplicatesView()
            }
            .sheet(isPresented: $showCreateRecipe) {
                RecipeEditSheet()
                    .ledgerSheet()
            }
            .sheet(isPresented: $showScanner, onDismiss: onLogged) {
                Group {
                    // The scanner brings its own NavigationStack; its post-scan
                    // steps are pushed inside it.
                    BarcodeScannerView()
                }
                .ledgerSheet()
            }
            .sheet(isPresented: $showQuickEntry) {
                QuickEntrySheet(date: logDate) {
                    onLogged()
                }
                .ledgerSheet()
            }
            .sheet(isPresented: $showAIMeal) {
                AIMealSheet(date: logDate, onLogged: { count in
                    toastMessage = L10n.aiMealItemsLogged(count)
                    onLogged()
                }, onQueued: { message in
                    toastMessage = message
                })
                .ledgerSheet()
            }
    }
}
