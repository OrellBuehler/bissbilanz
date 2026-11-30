import SwiftUI

struct DayLogView: View {
    @Environment(EntryRepository.self) private var entryRepository
    @Environment(FoodRepository.self) private var foodRepository
    @Environment(RecipeRepository.self) private var recipeRepository
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.colorSchemeContrast) private var colorSchemeContrast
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
    @State private var isLoading = true
    @State private var error: Error?
    @State private var showFoodSearch = false
    @State private var editingEntry: Entry?
    @State private var isCopying = false
    @State private var showQuickEntry = false
    @State private var showAIMeal = false
    @State private var errorMessage: String?
    @State private var toastMessage: String?
    @State private var searchText = ""

    /// Entries narrowed by the search field (matches the displayed name).
    private var filteredEntries: [Entry] {
        guard !searchText.isEmpty else { return entries }
        return entries.filter { $0.displayName.localizedCaseInsensitiveContains(searchText) }
    }

    private var mealGroups: [(String, [Entry])] {
        MealGrouping.group(filteredEntries)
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
            } else if entries.isEmpty {
                emptyView
            } else {
                entryList
            }
        }
        // Lets Siri resolve "this day" against the day on screen (iOS 18.4+;
        // a no-op before).
        .siriEntity(DaySummaryEntity.self, id: date)
        .navigationTitle(displayDate)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                Menu {
                    Button {
                        showAIMeal = true
                    } label: {
                        Label(L10n.aiMealEstimate, systemImage: "sparkles")
                    }

                    Button {
                        Task { await copyYesterday() }
                    } label: {
                        Label(L10n.copyYesterday, systemImage: "doc.on.doc")
                    }
                    .disabled(isCopying)

                    Button {
                        showQuickEntry = true
                    } label: {
                        Label(L10n.quickEntry, systemImage: "pencil")
                    }
                } label: {
                    Image(systemName: "ellipsis.circle")
                }
                .accessibilityLabel(L10n.more)

                Button {
                    showFoodSearch = true
                } label: {
                    Image(systemName: "plus")
                }
                .accessibilityLabel(L10n.addFood)
            }
        }
        // Unstructured for the same reason as the dashboard: the state writes
        // in `loadEntries` re-render the view, which cancels a refreshable task.
        .refreshable { await Task { await loadEntries() }.value }
        .sheet(isPresented: $showFoodSearch) {
            NavigationStack {
                FoodSearchView(date: date)
            }
            .onDisappear {
                Task { await loadEntries() }
            }
        }
        .sheet(isPresented: $showQuickEntry) {
            QuickEntrySheet(date: date) {
                Task { await loadEntries() }
            }
        }
        .sheet(isPresented: $showAIMeal) {
            AIMealSheet(date: date, onLogged: { _ in
                Task { await loadEntries() }
            }, onQueued: {
                toastMessage = L10n.aiTaskQueued
            })
        }
        .sheet(item: $editingEntry) { entry in
            // PATCH responses are raw DB rows without resolved macros — reload instead
            EntryEditSheet(entry: entry, imageUrl: imageUrl(for: entry)) { updated in
                if let movedDate = updated.date, movedDate != date {
                    let label = DateFormatting.date(from: movedDate).map { L10n.dayLabel($0) } ?? movedDate
                    toastMessage = L10n.entryMoved(to: label)
                }
                Task { await loadEntries() }
            }
        }
        .task { await loadEntries(showSpinner: true) }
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

    private var emptyView: some View {
        ContentUnavailableView {
            Label(L10n.noEntries, systemImage: "tray")
        } description: {
            Text(L10n.noEntriesYet)
        } actions: {
            VStack(spacing: 12) {
                Button {
                    showFoodSearch = true
                } label: {
                    Label(L10n.addFood, systemImage: "plus.circle.fill")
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
            ForEach(mealGroups, id: \.0) { mealType, mealEntries in
                Section {
                    ForEach(sortedByTime(mealEntries)) { entry in
                        entryRow(entry)
                            .listRowBackground(
                                entry.id == highlightedEntryId ? Color.accentColor.opacity(0.2) : nil
                            )
                            .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                                Button(role: .destructive) {
                                    Task { await deleteEntry(entry) }
                                } label: {
                                    Label(L10n.delete, systemImage: "trash")
                                }

                                Button {
                                    editingEntry = entry
                                } label: {
                                    Label(L10n.edit, systemImage: "pencil")
                                }
                                .tint(Brand.accent)
                            }
                            .swipeActions(edge: .leading) {
                                Button {
                                    editingEntry = entry
                                } label: {
                                    Label(L10n.edit, systemImage: "pencil")
                                }
                                .tint(Brand.accent)
                            }
                    }
                } header: {
                    mealHeader(mealType, mealEntries)
                }
            }
        }
        .brandForm()
        .listStyle(.insetGrouped)
        .searchable(text: $searchText, prompt: L10n.search)
        .overlay {
            if mealGroups.isEmpty, !searchText.isEmpty {
                ContentUnavailableView.search(text: searchText)
            }
        }
    }

    /// Meal section header: the meal name with the per-meal totals as compact,
    /// quietly tinted pills instead of a row of bright coloured numbers.
    private func mealHeader(_ mealType: String, _ mealEntries: [Entry]) -> some View {
        let cal = mealEntries.reduce(0.0) { $0 + $1.totalCalories }
        let p = mealEntries.reduce(0.0) { $0 + $1.totalProtein }
        let c = mealEntries.reduce(0.0) { $0 + $1.totalCarbs }
        let f = mealEntries.reduce(0.0) { $0 + $1.totalFat }
        return VStack(alignment: .leading, spacing: 6) {
            Text(L10n.mealName(mealType))
                .accessibilityAddTraits(.isHeader)
            HStack(spacing: 6) {
                MacroPill(value: "\(Int(cal)) cal", color: accessibleColor(.calories))
                MacroPill(label: "P", value: "\(Int(p))g", color: accessibleColor(.protein))
                MacroPill(label: "C", value: "\(Int(c))g", color: accessibleColor(.carbs))
                MacroPill(label: "F", value: "\(Int(f))g", color: accessibleColor(.fat))
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(MacroSpokenSummary.macros(calories: cal, protein: p, carbs: c, fat: f))
        }
    }

    private func accessibleColor(_ macro: AccessibleMacroColor.Macro) -> Color {
        AccessibleMacroColor.color(macro, colorScheme: colorScheme, contrast: colorSchemeContrast)
    }

    private func entryRow(_ entry: Entry) -> some View {
        Button {
            editingEntry = entry
        } label: {
            HStack {
                if let imageUrl = imageUrl(for: entry) {
                    FoodImageView(imageUrl: imageUrl)
                        .frame(width: 36, height: 36)
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                        .accessibilityHidden(true)
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(entry.displayName)
                        .font(.ledger(.body))
                        .foregroundStyle(.primary)
                    HStack(spacing: 5) {
                        if let time = entry.loggedTimeString {
                            Text(time)
                            Text("\u{00B7}")
                        }
                        Text("\(MacroFormat.servings(entry.servings))x \u{00B7} \(Int(entry.totalCalories)) cal")
                    }
                    .font(.ledger(.caption))
                    .monospacedDigit()
                    .foregroundStyle(.secondary)
                }
                Spacer()
                // Neutral, single-line macro summary — the colour now lives only
                // in the meal-header pills, so the list reads calmly.
                Text("P\(Int(entry.totalProtein)) C\(Int(entry.totalCarbs)) F\(Int(entry.totalFat))")
                    .font(.ledger(.caption2))
                    .monospacedDigit()
                    .foregroundStyle(.secondary)
            }
        }
        // List otherwise tints Button labels with the accent color, overriding
        // the explicit .primary/.secondary colors set above.
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(entryAccessibilityLabel(entry))
    }

    private func entryAccessibilityLabel(_ entry: Entry) -> String {
        var parts = [entry.displayName]
        if let time = entry.loggedTimeString { parts.append(time) }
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

    private func loadEntries(showSpinner: Bool = false) async {
        entries = entryRepository.entries(date: date)
        resolveEntryImages()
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

/// A compact, quietly tinted capsule for a single macro total — used in the
/// day-log meal headers to replace the row of bright coloured numbers.
private struct MacroPill: View {
    var label: String = ""
    let value: String
    let color: Color

    var body: some View {
        HStack(spacing: 3) {
            if !label.isEmpty {
                Text(label).fontWeight(.semibold)
            }
            Text(value).monospacedDigit()
        }
        .font(.ledger(.caption2))
        .foregroundStyle(color)
        .padding(.horizontal, 7)
        .padding(.vertical, 3)
        .background(color.opacity(0.16), in: Capsule())
    }
}
