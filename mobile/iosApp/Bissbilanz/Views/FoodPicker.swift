import SwiftUI

/// Food search step for picking a food, pushed within another flow's stack — a recipe's
/// ingredients, a food's merge target, a food package's mapping. The system back button covers
/// cancellation, and picking a food pops back. As on Android's picker (`FoodPickerSheet`) a
/// search lists the user's own foods, then the Swiss Food Composition Database, then Open Food
/// Facts (`FoodPickerSources`); picking a hit of either first copies it into the user's own
/// foods, and that food is the one picked.
struct FoodPicker: View {
    @Environment(FoodRepository.self) private var foodRepository
    @Environment(AppModeManager.self) private var appMode
    @Environment(ConnectivityMonitor.self) private var connectivity
    @Environment(\.dismiss) private var dismiss

    let onPicked: (Food) -> Void
    /// Food ids to leave out of results — the food-merge flow uses this so a
    /// food can't be picked as its own merge target.
    var excludingIds: Set<String> = []
    /// Leaves out foods measured in the other dimension (mass vs. volume) — a
    /// food package's new food can only be swapped for one of its own kind.
    var dimension: ServingUnit.Dimension?
    /// False when only the user's own foods make sense as a result: picking an
    /// Open Food Facts or Swiss hit would create a new food.
    var allowsOpenFoodFacts = true

    @State private var query = ""
    @State private var results: [Food] = []
    @State private var offOutcome = OpenFoodFactsSearchOutcome.absent
    @State private var swiss = SwissFoodResults()
    @State private var isSearching = false
    @State private var isSearchingOff = false
    @State private var isResolvingOff = false
    @State private var resolvingSwissId: String?
    @State private var errorMessage: String?
    @State private var searchTask: Task<Void, Never>?
    @State private var swissTask: Task<Void, Never>?
    /// When the query last changed: Open Food Facts waits for a pause in typing.
    @State private var typedAt = ContinuousClock.now

    /// A hit being copied into the user's foods: every row waits for it, so a second tap can't
    /// pick another food after the first one has closed the picker.
    private var isResolving: Bool {
        isResolvingOff || resolvingSwissId != nil
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            RecipeSearchField(query: $query, prompt: L10n.searchFoods)
                .accessibilityIdentifier("foodPicker.search")
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.top, 12)
                .padding(.bottom, 4)
            resultsContent
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                .scrollDismissesKeyboard(.immediately)
        }
        .ledgerScreenBackground()
        .navigationTitle(L10n.selectFood)
        .navigationBarTitleDisplayMode(.inline)
        .onChange(of: query) { _, newValue in
            typedAt = ContinuousClock.now
            searchTask?.cancel()
            swissTask?.cancel()
            searchTask = Task {
                try? await Task.sleep(nanoseconds: 300_000_000)
                guard !Task.isCancelled else { return }
                await search(newValue)
            }
        }
        .onDisappear {
            searchTask?.cancel()
            swissTask?.cancel()
        }
        .alert(L10n.error, isPresented: .init(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })) {
            Button(L10n.ok, role: .cancel) {}
        } message: {
            if let errorMessage { Text(errorMessage) }
        }
    }

    @ViewBuilder
    private var resultsContent: some View {
        let swissShown = allowsOpenFoodFacts ? FoodPickerSources.swiss(swiss.products, own: results) : []
        if query.count < 2 {
            LedgerEmptyState(title: L10n.search, message: L10n.typeToSearchHint)
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.top, 12)
        } else if isSearching {
            LoadingView()
        } else if results.isEmpty, swissShown.isEmpty, !offOutcome.showsGroup, !isSearchingOff, !swiss.isLoading {
            LedgerEmptyState(title: L10n.noResults, message: "\(L10n.noResults): \"\(query)\"")
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.top, 12)
        } else {
            List {
                ForEach(results) { food in
                    Button {
                        onPicked(food)
                        dismiss()
                    } label: {
                        // Matches the main food search rows; nothing is
                        // reserved when the food has no picture.
                        LedgerFoodRowContent(
                            name: food.name,
                            brand: food.brand,
                            calories: food.calories,
                            protein: food.protein,
                            carbs: food.carbs,
                            fat: food.fat,
                            imageUrl: food.imageUrl
                        )
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.ledgerPress)
                    .disabled(isResolving)
                    .accessibilityElement(children: .combine)
                    .ledgerListRow()
                }
                if allowsOpenFoodFacts {
                    swissSection(swissShown)
                }
                if isSearchingOff || offOutcome.showsGroup {
                    openFoodFactsSection
                }
            }
            .ledgerList()
        }
    }

    /// The Swiss Food Composition Database between the user's own foods and Open Food Facts, with
    /// its source under the rows. While it loads a quiet line takes the rows' place; when it has
    /// nothing, or could not answer, there is no group, as on Android.
    @ViewBuilder
    private func swissSection(_ products: [SwissFoodProduct]) -> some View {
        if !products.isEmpty || swiss.isLoading {
            Section {
                LedgerSectionHeader(L10n.swissFoodsSection)
                    .ledgerBlockRow()
                ForEach(products) { product in
                    swissRow(product)
                }
                if products.isEmpty {
                    FoodSourceStatusRow(text: L10n.swissFoodsSearching)
                }
                if let first = products.first {
                    SwissFoodAttribution(source: first.sourceName, url: SwissFoodSource.url(first.sourceUrl))
                        .ledgerListRow(top: 4)
                        .listRowSeparator(.hidden)
                }
            }
        }
    }

    private func swissRow(_ product: SwissFoodProduct) -> some View {
        let food = product.food
        return HStack(spacing: 4) {
            Button {
                Task { await pickFromSwiss(product) }
            } label: {
                LedgerFoodRowContent(
                    name: product.name,
                    calories: food.calories,
                    protein: food.protein,
                    carbs: food.carbs,
                    fat: food.fat
                )
                .contentShape(Rectangle())
            }
            .buttonStyle(.ledgerPress)
            .disabled(isResolving)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(swissAccessibilityLabel(product))
            .accessibilityAddTraits(.isButton)

            if resolvingSwissId == product.id {
                ProgressView()
                    .frame(width: Ledger.Metric.touchTarget, height: Ledger.Metric.touchTarget)
                    .padding(.trailing, -10)
            }
        }
        .ledgerListRow()
    }

    private func swissAccessibilityLabel(_ product: SwissFoodProduct) -> String {
        let food = product.food
        return [
            product.name,
            MacroSpokenSummary.macros(calories: food.calories, protein: food.protein, carbs: food.carbs, fat: food.fat),
            L10n.swissFoodsSection,
        ].joined(separator: ", ")
    }

    private var openFoodFactsSection: some View {
        Section {
            LedgerSectionHeader(L10n.openFoodFacts)
                .ledgerBlockRow()
            if isSearchingOff {
                HStack {
                    Spacer()
                    ProgressView()
                    Spacer()
                }
                .ledgerListRow()
                .listRowSeparator(.hidden)
            } else if offOutcome == .unavailable {
                FoodSourceStatusRow(text: L10n.openFoodFactsUnavailable)
            } else {
                ForEach(FoodPickerSources.openFoodFacts(offOutcome.hits)) { hit in
                    Button {
                        Task { await pickFromOpenFoodFacts(hit) }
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
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.ledgerPress)
                    .disabled(isResolving)
                    .accessibilityElement(children: .combine)
                    .ledgerListRow()
                }
            }
        }
    }

    /// Copy-on-use, exactly like the main food search: the hit becomes a food in
    /// the user's own database (or resolves to the one already there) before it
    /// can be an ingredient — a recipe references a food id, not a product.
    private func pickFromOpenFoodFacts(_ hit: BissbilanzAPI.OpenFoodFactsSearchHit) async {
        guard !isResolving else { return }
        isResolvingOff = true
        defer { isResolvingOff = false }
        do {
            guard let food = try await foodRepository.findOrCreateFromOpenFoodFacts(barcode: hit.barcode) else {
                errorMessage = L10n.openFoodFactsAddFailed
                return
            }
            onPicked(food)
            dismiss()
        } catch {
            ErrorReporter.captureWarning("Open Food Facts ingredient resolution failed", context: ["reason": ErrorReporter.reason(for: error)])
            errorMessage = L10n.openFoodFactsAddFailed
        }
    }

    /// The same copy-on-use for a Swiss hit: the save route makes it the user's own food (or
    /// returns the copy they already have), one request at a time per food.
    private func pickFromSwiss(_ product: SwissFoodProduct) async {
        guard !isResolving else { return }
        resolvingSwissId = product.id
        defer { resolvingSwissId = nil }
        do {
            let food = try await foodRepository.adoptSwissFood(product)
            onPicked(food)
            dismiss()
        } catch {
            errorMessage = SwissFoodFailure.adoptionMessage(for: error)
        }
    }

    /// Only the search for the query still in the field writes back, and every exit clears the
    /// spinners, including the cancellation guards below — a superseded search can't switch off
    /// the flags its successor just turned on (guarded on the query still being the one in the
    /// field). The own foods come first; the Swiss group and Open Food Facts are asked once they
    /// are in, on the number of foods the search found (`FoodPickerSources`), Open Food Facts only
    /// after a pause in typing (`OpenFoodFactsSearchRule`), which more typing cancels.
    private func search(_ query: String) async {
        defer {
            if query == self.query {
                isSearching = false
                isSearchingOff = false
            }
        }
        guard query.count >= 2 else {
            results = []
            offOutcome = .absent
            swiss.clear()
            return
        }
        isSearching = true
        let found = await foodRepository.searchFoods(query: query)
        guard !Task.isCancelled, query == self.query else { return }
        results = FoodPickerSources.pickable(found, excluding: excludingIds, dimension: dimension)
        isSearching = false
        searchSwiss(query, ownMatches: found.count)
        offOutcome = .absent
        guard FoodPickerSources.asksOpenFoodFacts(
            allowsExternal: allowsOpenFoodFacts,
            query: query,
            isOnline: connectivity.isOnline,
            ownMatches: found.count
        ) else {
            isSearchingOff = false
            return
        }
        isSearchingOff = true
        try? await Task.sleep(until: typedAt.advanced(by: OpenFoodFactsSearchRule.typingPause), clock: .continuous)
        guard !Task.isCancelled, query == self.query else { return }
        let outcome = await foodRepository.searchOpenFoodFacts(query: query)
        guard !Task.isCancelled, query == self.query else { return }
        offOutcome = outcome
    }

    /// The Swiss group, in the app's language (`SwissFoodSource.language`) and beside Open Food
    /// Facts, never holding it up. A search the rules don't ask for empties the group.
    private func searchSwiss(_ query: String, ownMatches: Int) {
        swissTask?.cancel()
        guard FoodPickerSources.asksSwiss(
            allowsExternal: allowsOpenFoodFacts,
            query: query,
            isLocalMode: appMode.isLocal,
            isOnline: connectivity.isOnline,
            ownMatches: ownMatches
        ) else {
            swiss.clear()
            return
        }
        let language = SwissFoodSource.language(L10n.currentLocale)
        let repository = foodRepository
        let group = swiss
        swissTask = Task {
            await group.load(for: query) { await repository.searchSwissFoods(query: query, language: language) }
        }
    }
}
