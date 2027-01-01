import SwiftUI

/// One day's log as the Today screen draws its meals: the day's calories
/// against the goal and the macro columns on top, a search field, then one
/// ledger per meal (name, mono total, accent "+") with a two-line row per
/// entry. A tap edits an entry; swipes edit or delete it.
struct DayLogView: View {
    @Environment(EntryRepository.self) private var entryRepository
    @Environment(FoodRepository.self) private var foodRepository
    @Environment(RecipeRepository.self) private var recipeRepository
    @Environment(GoalsRepository.self) private var goalsRepository
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @Environment(MealPlanRepository.self) private var mealPlanRepository
    @Environment(\.scenePhase) private var scenePhase
    let date: String
    /// Set from a "where it's logged" list: this entry is scrolled to and
    /// briefly highlighted.
    var highlightEntryId: String?

    @State private var entries: [Entry] = []
    @State private var revealedEntryId: String?
    @State private var highlightedEntryId: String?
    /// Image URL per logged food/recipe id, resolved from the local store
    /// whenever the entry list changes. An entry row carries no image of its
    /// own, and looking one up per row per render would be a SwiftData fetch
    /// inside `body`.
    @State private var entryImageUrls: [String: String] = [:]
    /// The day's goals, adjusted for its activity like the dashboard's.
    @State private var goals: Goals = .defaults
    /// The kcal the day's activity added to its calorie goal (0 without).
    @State private var activityBonus = 0
    /// The `todayHeroFigure` preference, which picks the headline's figure.
    @State private var heroFigure: String?
    @State private var isLoading = true
    @State private var error: Error?
    @State private var showFoodSearch = false
    /// The meal a header's "+" opens Log food on; nil for the toolbar "+".
    @State private var searchMealType: String?
    @State private var editingEntry: Entry?
    @State private var isCopying = false
    @State private var showQuickEntry = false
    @State private var showAIMeal = false
    @State private var errorMessage: String?
    @State private var toastMessage: String?
    @State private var searchText = ""
    @State private var openedPlannedMeal: PlannedMeal?
    @State private var loggingPlannedMeal: PlannedMeal?

    /// Entries narrowed by the search field (matches the displayed name).
    private var filteredEntries: [Entry] {
        guard !searchText.isEmpty else { return entries }
        return entries.filter { $0.displayName.localizedCaseInsensitiveContains(searchText) }
    }

    private var openPlannedMeals: [PlannedMeal] {
        mealPlanRepository.openMeals(on: date)
    }

    private var mealSections: [DayMealSection] {
        let planned = searchText.isEmpty
            ? openPlannedMeals
            : openPlannedMeals.filter { $0.name.localizedCaseInsensitiveContains(searchText) }
        return DayMealSection.merge(entries: filteredEntries, planned: planned)
    }

    /// The whole day's totals, whatever the search field narrows the list to.
    private var totals: DashboardTotals {
        DashboardTotals(
            calories: entries.reduce(0) { $0 + $1.totalCalories },
            protein: entries.reduce(0) { $0 + $1.totalProtein },
            carbs: entries.reduce(0) { $0 + $1.totalCarbs },
            fat: entries.reduce(0) { $0 + $1.totalFat },
            fiber: entries.reduce(0) { $0 + $1.totalFiber }
        )
    }

    /// Logged-time order within a meal; entries without a timestamp sort last.
    private func sortedByTime(_ items: [Entry]) -> [Entry] {
        items.sorted { ($0.loggedAt ?? .distantFuture) < ($1.loggedAt ?? .distantFuture) }
    }

    var body: some View {
        Group {
            if isLoading {
                LoadingView()
            } else if let error {
                ErrorView(error: error) { Task { await loadEntries() } }
            } else if entries.isEmpty, openPlannedMeals.isEmpty {
                emptyView
            } else {
                entryList
            }
        }
        .ledgerScreenBackground()
        // Lets Siri resolve "this day" against the day on screen (iOS 18.4+;
        // a no-op before).
        .siriEntity(DaySummaryEntity.self, id: date)
        .navigationTitle(displayDate)
        .navigationBarTitleDisplayMode(.inline)
        .ledgerToolbarActions {
            DayLogToolbarActions(
                isCopying: isCopying,
                onAIMeal: { showAIMeal = true },
                onCopyYesterday: { Task { await copyYesterday() } },
                onQuickEntry: { showQuickEntry = true },
                onAddFood: { openFoodSearch(mealType: nil) }
            )
        }
        // Unstructured for the same reason as the dashboard: the state writes
        // in `loadEntries` re-render the view, which cancels a refreshable task.
        .refreshable { await Task { await loadEntries() }.value }
        .sheet(isPresented: $showFoodSearch) {
            NavigationStack {
                FoodSearchView(date: date, initialMealType: searchMealType)
            }
            .onDisappear {
                Task { await loadEntries() }
            }
            .ledgerSheet()
        }
        .sheet(isPresented: $showQuickEntry) {
            QuickEntrySheet(date: date) {
                Task { await loadEntries() }
            }
            .ledgerSheet()
        }
        .sheet(isPresented: $showAIMeal) {
            AIMealSheet(date: date, onLogged: { _ in
                Task { await loadEntries() }
            }, onQueued: { message in
                toastMessage = message
            })
            .ledgerSheet()
        }
        .sheet(item: $editingEntry) { entry in
            Group {
                // PATCH responses are raw DB rows without resolved macros — reload instead
                EntryEditSheet(entry: entry, imageUrl: imageUrl(for: entry)) { updated in
                    if let movedDate = updated.date, movedDate != date {
                        let label = DateFormatting.date(from: movedDate).map { L10n.dayLabel($0) } ?? movedDate
                        toastMessage = L10n.entryMoved(to: label)
                    }
                    Task { await loadEntries() }
                }
            }
            .ledgerSheet()
        }
        .task { await loadEntries(showSpinner: true) }
        // Coming back from another tab (Settings changed the goals or the big
        // number): repaint the headline from the store, as Today does. Local
        // reads only, no fetch.
        .onAppear { loadGoals() }
        // `.task` doesn't re-run on foreground (same view identity), so
        // entries logged server-side (MCP agents, other devices) while the
        // app was backgrounded wouldn't appear without a manual
        // pull-to-refresh. Local data renders first, so this is invisible
        // when nothing changed.
        .onChange(of: scenePhase) { _, phase in
            if phase == .active {
                Task { await loadEntries() }
            }
        }
        // The assistant changed entries and the store already pulled them again.
        .onReceive(NotificationCenter.default.publisher(for: ChatStore.didChangeDataNotification)) { _ in
            entries = entryRepository.entries(date: date)
            resolveEntryImages()
        }
        .toast(message: $toastMessage)
        .modifier(PlannedMealActions(
            opened: $openedPlannedMeal,
            logging: $loggingPlannedMeal,
            toastMessage: $toastMessage,
            onChange: { Task { await loadEntries() } }
        ))
        .alert(L10n.error, isPresented: .init(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })) {
            Button(L10n.ok, role: .cancel) {}
        } message: {
            if let errorMessage { Text(errorMessage) }
        }
    }

    private var displayDate: String {
        if let parsed = DateFormatting.date(from: date) {
            return L10n.dayLabel(parsed)
        }
        return date
    }

    private func openFoodSearch(mealType: String?) {
        searchMealType = mealType.map { Self.storedMealType($0) }
        showFoodSearch = true
    }

    /// `MealGrouping` keys the standard meals in lower case; Log food lists
    /// them as stored ("Breakfast"), so its menu would gain a duplicate.
    private nonisolated static func storedMealType(_ key: String) -> String {
        WidgetSnapshotWriter.standardMealTypes.first { $0.caseInsensitiveCompare(key) == .orderedSame } ?? key
    }

    private var emptyView: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                DayLogTotals(totals: totals, goals: goals, activityBonus: activityBonus, heroFigure: heroFigure)
                LedgerEmptyState(title: L10n.noEntries, message: L10n.noEntriesYet) {
                    HStack(spacing: 10) {
                        Button {
                            openFoodSearch(mealType: nil)
                        } label: {
                            Label(L10n.addFood, systemImage: "plus")
                        }
                        .buttonStyle(.ledgerPrimary)

                        Button {
                            Task { await copyYesterday() }
                        } label: {
                            Label(L10n.copyYesterday, systemImage: "doc.on.doc")
                        }
                        .buttonStyle(.ledgerSecondary)
                        .disabled(isCopying)
                    }
                }
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, 16)
        }
    }

    private var entryList: some View {
        ScrollViewReader { proxy in
            entryListContent
                .onAppear { revealHighlightedEntry(proxy) }
                .onChange(of: entries.map(\.id)) { _, _ in revealHighlightedEntry(proxy) }
        }
    }

    private func revealHighlightedEntry(_ proxy: ScrollViewProxy) {
        guard let target = highlightEntryId, revealedEntryId != target,
              entries.contains(where: { $0.id == target })
        else { return }
        revealedEntryId = target
        highlightedEntryId = target
        proxy.scrollTo(target, anchor: .center)
        Task {
            try? await Task.sleep(for: .seconds(4))
            highlightedEntryId = nil
        }
    }

    private var entryListContent: some View {
        List {
            DayLogTotals(totals: totals, goals: goals, activityBonus: activityBonus, heroFigure: heroFigure)
                .padding(.top, 12)
                .padding(.bottom, 8)
                .ledgerListRow()
                .listRowSeparator(.hidden)
            DayLogSearchField(text: $searchText)
                .padding(.vertical, 8)
                .ledgerListRow()
                .listRowSeparator(.hidden)
            let sections = mealSections
            if sections.isEmpty, !searchText.isEmpty {
                LedgerEmptyState(title: L10n.noResults, message: "\(L10n.noResults): \"\(searchText)\"")
                    .ledgerListRow()
                    .listRowSeparator(.hidden)
            }
            ForEach(sections) { section in
                let mealType = section.mealType
                let mealEntries = section.entries
                Section {
                    ForEach(sortedByTime(mealEntries)) { entry in
                        entryRow(
                            entry,
                            isLast: section.planned.isEmpty && entry.id == sortedByTime(mealEntries).last?.id
                        )
                    }
                    ForEach(section.planned) { planned in
                        PlannedMealRow(
                            meal: planned,
                            showsDivider: false,
                            onOpen: { openedPlannedMeal = planned },
                            onLog: { loggingPlannedMeal = planned }
                        )
                        .ledgerListRow()
                        .ledgerGroupEnd(planned.id == section.planned.last?.id)
                    }
                } header: {
                    MealLedgerHeader(
                        mealType: mealType,
                        entries: mealEntries,
                        onAdd: { openFoodSearch(mealType: mealType) },
                        planned: section.plannedCalories
                    )
                    // The plain list already spaces its sections; this brings
                    // the gap between meals near the Today screen's.
                    .padding(.top, 6)
                    .padding(.horizontal, Ledger.Metric.screenPadding)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Ledger.ground)
                    .listRowInsets(EdgeInsets())
                }
            }
        }
        .ledgerList()
    }

    private func entryRow(_ entry: Entry, isLast: Bool) -> some View {
        Button {
            editingEntry = entry
        } label: {
            DayLogEntryRow(entry: entry, imageUrl: imageUrl(for: entry))
        }
        .buttonStyle(.ledgerPress)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(entryAccessibilityLabel(entry))
        .accessibilityAddTraits(.isButton)
        .listRowInsets(EdgeInsets(
            top: 0,
            leading: Ledger.Metric.screenPadding,
            bottom: 0,
            trailing: Ledger.Metric.screenPadding
        ))
        .listRowBackground(entry.id == highlightedEntryId ? Ledger.raised : Ledger.ground)
        .listRowSeparatorTint(Ledger.hairline)
        .listRowSeparator(isLast ? .hidden : .automatic, edges: .bottom)
        .alignmentGuide(.listRowSeparatorTrailing) { dimensions in
            dimensions[.trailing]
        }
        .swipeActions(edge: .trailing, allowsFullSwipe: true) {
            Button(role: .destructive) {
                Task { await deleteEntry(entry) }
            } label: {
                Label(L10n.delete, systemImage: "trash")
            }
            .tint(LedgerSwipe.destructive)

            Button {
                editingEntry = entry
            } label: {
                Label(L10n.edit, systemImage: "pencil")
            }
            .tint(LedgerSwipe.neutral)
        }
        .swipeActions(edge: .leading) {
            Button {
                editingEntry = entry
            } label: {
                Label(L10n.edit, systemImage: "pencil")
            }
            .tint(LedgerSwipe.neutral)
        }
    }

    private func entryAccessibilityLabel(_ entry: Entry) -> String {
        var parts = [entry.displayName]
        if let time = entry.loggedClockTime() { parts.append(time) }
        parts.append(MacroSpokenSummary.macros(
            calories: entry.totalCalories,
            protein: entry.totalProtein,
            carbs: entry.totalCarbs,
            fat: entry.totalFat
        ))
        return parts.joined(separator: ", ")
    }

    private func imageUrl(for entry: Entry) -> String? {
        // The list response resolves the food's or recipe's image server-side;
        // the local map is the fallback for rows that carry none — optimistic
        // entries, blobs cached before the field existed, and Local mode.
        if let url = entry.imageUrl, !url.isEmpty { return url }
        if let foodId = entry.foodId, let url = entryImageUrls[foodId] { return url }
        if let recipeId = entry.recipeId { return entryImageUrls[recipeId] }
        return nil
    }

    /// Rebuilds `entryImageUrls` for the current entries. One store read per
    /// distinct food/recipe, so a day of the same food costs one lookup.
    private func resolveEntryImages() {
        var urls: [String: String] = [:]
        var seen: Set<String> = []
        for entry in entries {
            if let foodId = entry.foodId, seen.insert(foodId).inserted {
                urls[foodId] = foodRepository.food(id: foodId)?.imageUrl
            }
            if let recipeId = entry.recipeId, seen.insert(recipeId).inserted {
                urls[recipeId] = recipeRepository.recipe(id: recipeId)?.imageUrl
            }
        }
        // Assigning a nil to a dictionary subscript removes the key, so foods
        // without an image simply never land in the map.
        entryImageUrls = urls
    }

    /// The calorie and macro goals of the day, raised by its activity when
    /// the user has that switched on — the budget the dashboard shows.
    private func loadGoals() {
        let base = goalsRepository.goals() ?? .defaults
        let preferences = preferencesRepository.preferences() ?? .defaults
        let adjusted = adjustGoalsForActivity(
            goals: base,
            activityCalories: entryRepository.dayProperties(date: date)?.activityCalories,
            enabled: preferences.activityGoalAdjustment,
            creditPercent: preferences.activityCreditPercent
        )
        goals = adjusted.goals
        activityBonus = adjusted.activityBonus
        heroFigure = preferences.todayHeroFigure
    }

    private func loadEntries(showSpinner: Bool = false) async {
        entries = entryRepository.entries(date: date)
        resolveEntryImages()
        loadGoals()
        if showSpinner { isLoading = entries.isEmpty }
        error = nil
        do {
            try await entryRepository.refresh(date: date)
            entries = entryRepository.entries(date: date)
            resolveEntryImages()
        } catch {
            // Local data still renders — only block the screen when there is none.
            if entries.isEmpty { self.error = error }
        }
        do {
            try await mealPlanRepository.refresh(
                from: MealPlanRepository.shifted(date, by: -3), to: date
            )
        } catch {
            ErrorReporter.addBreadcrumb("Meal plan refresh failed", category: "sync", data: [
                "reason": ErrorReporter.reason(for: error)
            ])
        }
        do {
            try await entryRepository.refreshDayProperties(date: date)
        } catch {
            ErrorReporter.capture(error, context: ["operation": "DayLogView.refreshDayProperties"])
        }
        loadGoals()
        isLoading = false
    }

    private func deleteEntry(_ entry: Entry) async {
        do {
            try await entryRepository.deleteEntry(id: entry.id)
        } catch {
            errorMessage = error.localizedDescription
        }
        withAnimation { entries = entryRepository.entries(date: date) }
        resolveEntryImages()
    }

    private func copyYesterday() async {
        isCopying = true
        let viewedDate = DateFormatting.date(from: date) ?? Date()
        let yesterday = viewedDate.adding(days: -1).isoDateString
        do {
            try await entryRepository.copyEntries(fromDate: yesterday, toDate: date)
            withAnimation { entries = entryRepository.entries(date: date) }
            resolveEntryImages()
            UINotificationFeedbackGenerator().notificationOccurred(.success)
        } catch {
            errorMessage = error.localizedDescription
        }
        isCopying = false
    }
}

/// The overflow menu (AI estimate, copy yesterday, quick entry) and the "+"
/// that opens Log food, as 44-point icons in the navigation bar.
private struct DayLogToolbarActions: View {
    let isCopying: Bool
    let onAIMeal: () -> Void
    let onCopyYesterday: () -> Void
    let onQuickEntry: () -> Void
    let onAddFood: () -> Void

    var body: some View {
        HStack(spacing: 2) {
            Menu {
                Button(action: onAIMeal) {
                    Label(L10n.aiMealEstimate, systemImage: "sparkles")
                }
                Button(action: onCopyYesterday) {
                    Label(L10n.copyYesterday, systemImage: "doc.on.doc")
                }
                .disabled(isCopying)
                Button(action: onQuickEntry) {
                    Label(L10n.quickEntry, systemImage: "bolt")
                }
            } label: {
                LedgerIconGlyph(systemImage: "ellipsis")
            }
            .accessibilityLabel(L10n.more)

            LedgerIconButton(systemImage: "plus", accessibilityLabel: L10n.addFood, tint: Ledger.accent, action: onAddFood)
        }
    }
}

/// The day's figure as Today picks it (`todayHeroFigure`) over the goal bar
/// with the other two figures under it, what the day's activity added to that
/// goal ("+160 kcal from activity", as on Today), then the macro columns
/// against their goals — the Today headline at the size of a section.
private struct DayLogTotals: View {
    let totals: DashboardTotals
    let goals: Goals
    let activityBonus: Int
    let heroFigure: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            TodayHeroNumber(
                hero: TodayHero.resolve(
                    mode: heroFigure,
                    eaten: totals.calories,
                    goal: goals.calorieGoal,
                    activityBonus: activityBonus
                ),
                type: .figure
            )
            if activityBonus > 0 {
                Text(L10n.daySummaryActivityBonus(activityBonus))
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
                    .padding(.top, -10)
            }
            LedgerMacroColumns(columns: DashboardMacroColumns.columns(totals: totals, goals: goals))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// The outlined search field over the meals.
private struct DayLogSearchField: View {
    @Binding var text: String

    var body: some View {
        LedgerFieldChrome(systemImage: "magnifyingglass") {
            HStack(spacing: 6) {
                TextField(L10n.search, text: $text, prompt: ledgerPrompt(L10n.ledgerSearchEntries))
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(.search)
                if !text.isEmpty {
                    Button {
                        text = ""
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
    }
}

/// One entry: the photo when there is one, the name with its portion
/// ("1.5×"), a mono line with the time and macros, and the mono calories.
private struct DayLogEntryRow: View {
    let entry: Entry
    let imageUrl: String?

    @ScaledMetric(relativeTo: .body) private var thumbnail: CGFloat = 36

    /// "1.5×" next to the name; nothing for a single serving.
    private var portion: String? {
        abs(entry.servings - 1) < 0.001 ? nil : "\(MacroFormat.servings(entry.servings))\u{00D7}"
    }

    private var metaLine: String {
        let macros = LedgerMacroLine.macros(
            protein: entry.totalProtein,
            carbs: entry.totalCarbs,
            fat: entry.totalFat
        )
        guard let time = entry.loggedClockTime() else { return macros }
        return "\(time) \u{00B7} \(macros)"
    }

    var body: some View {
        HStack(spacing: 12) {
            if let imageUrl {
                FoodImageView(imageUrl: imageUrl)
                    .frame(width: thumbnail, height: thumbnail)
                    .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
            }
            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(entry.displayName)
                        .ledgerType(.body)
                        .foregroundStyle(Ledger.ink)
                        .lineLimit(2)
                    if let portion {
                        Text(portion)
                            .ledgerType(.label)
                            .foregroundStyle(Ledger.secondary)
                            .fixedSize()
                    }
                }
                Text(metaLine)
                    .ledgerType(.meta)
                    .foregroundStyle(Ledger.secondary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Text(MacroFormat.kcal(entry.totalCalories))
                .ledgerType(.rowValueLarge)
                .foregroundStyle(Ledger.ink)
                .lineLimit(1)
                .fixedSize()
        }
        .padding(.vertical, 8)
        .frame(minHeight: Ledger.Metric.pickerRowHeight)
        .contentShape(Rectangle())
    }
}
