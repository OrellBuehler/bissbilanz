import SwiftUI

struct SupplementsView: View {
    @Environment(SupplementRepository.self) private var supplementRepository
    /// Pushed or in a sheet rather than a tab root: the native bar stays then,
    /// with its back button.
    @Environment(\.isPresented) private var isPresented

    @State private var supplements: [Supplement] = []
    @State private var loggedIds: Set<String> = []
    @State private var isLoading = true
    @State private var showCreateSheet = false
    @State private var editingSupplement: Supplement?
    @State private var expandedIds: Set<String> = []
    @State private var errorMessage: String?
    @State private var showsHistory = false

    /// Today's checklist: the active supplements due today, as on Today.
    private var activeSupplements: [Supplement] {
        supplements.filter { $0.isActive && SupplementSchedule.isDue($0, onDay: DateFormatting.today) }
    }

    /// Active, but scheduled for other days (a weekly one); listed so they stay editable.
    private var notDueSupplements: [Supplement] {
        supplements.filter { $0.isActive && !SupplementSchedule.isDue($0, onDay: DateFormatting.today) }
    }

    private var inactiveSupplements: [Supplement] {
        supplements.filter { !$0.isActive }
    }

    var body: some View {
        NavigationStack {
            List {
                if !isPresented {
                    LedgerScreenHeader(title: L10n.supplements) {
                        LedgerIconButton(systemImage: "clock.arrow.circlepath", accessibilityLabel: L10n.supplementHistory) {
                            showsHistory = true
                        }
                        LedgerIconButton(systemImage: "plus", accessibilityLabel: L10n.createSupplement, tint: Ledger.accent) {
                            showCreateSheet = true
                        }
                        .padding(.trailing, -10)
                    }
                    .ledgerBlockRow(top: 8)
                }
                if isLoading {
                    ProgressView()
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 48)
                        .ledgerBlockRow()
                } else if supplements.isEmpty {
                    LedgerEmptyState(title: L10n.supplements, message: L10n.noEntriesYet) {
                        Button(L10n.createSupplement) { showCreateSheet = true }
                            .buttonStyle(.ledgerPrimary)
                    }
                    .ledgerBlockRow()
                } else {
                    SupplementsHeadline(
                        taken: activeSupplements.filter { loggedIds.contains($0.id) }.count,
                        total: activeSupplements.count
                    )
                        .ledgerBlockRow(top: isPresented ? 12 : 18)
                    if !activeSupplements.isEmpty {
                        LedgerSectionHeader(L10n.ledgerBodyTodaysChecklist)
                            .ledgerBlockRow(top: 28)
                        SupplementRows(
                            supplements: activeSupplements,
                            loggedIds: loggedIds,
                            expandedIds: $expandedIds,
                            onToggle: { supplement, isTaken in
                                Task { await toggleSupplement(supplement, isTaken: isTaken) }
                            },
                            onEdit: { editingSupplement = $0 },
                            onDelete: { supplement in Task { await deleteSupplement(supplement) } }
                        )
                    }
                    if !notDueSupplements.isEmpty {
                        LedgerSectionHeader(L10n.ledgerBodyNotDueToday)
                            .ledgerBlockRow(top: 28)
                        SupplementRows(
                            supplements: notDueSupplements,
                            loggedIds: loggedIds,
                            expandedIds: $expandedIds,
                            onToggle: { supplement, isTaken in
                                Task { await toggleSupplement(supplement, isTaken: isTaken) }
                            },
                            onEdit: { editingSupplement = $0 },
                            onDelete: { supplement in Task { await deleteSupplement(supplement) } }
                        )
                    }
                    if !inactiveSupplements.isEmpty {
                        LedgerSectionHeader(L10n.inactive)
                            .ledgerBlockRow(top: 28)
                        SupplementRows(
                            supplements: inactiveSupplements,
                            loggedIds: loggedIds,
                            expandedIds: $expandedIds,
                            onToggle: { supplement, isTaken in
                                Task { await toggleSupplement(supplement, isTaken: isTaken) }
                            },
                            onEdit: { editingSupplement = $0 },
                            onDelete: { supplement in Task { await deleteSupplement(supplement) } }
                        )
                    }
                }
                Color.clear
                    .ledgerBlockRow(top: 0, bottom: Ledger.Metric.screenPadding)
            }
            .ledgerList()
            .environment(\.defaultMinListRowHeight, 0)
            .ledgerStatusBarBackground()
            .navigationTitle(L10n.supplements)
            .ledgerNavigationBar(isRoot: !isPresented)
            .ledgerToolbarActions {
                if isPresented {
                    LedgerIconButton(systemImage: "clock.arrow.circlepath", accessibilityLabel: L10n.supplementHistory) {
                        showsHistory = true
                    }
                    LedgerIconButton(systemImage: "plus", accessibilityLabel: L10n.createSupplement, tint: Ledger.accent) {
                        showCreateSheet = true
                    }
                }
            }
            .navigationDestination(isPresented: $showsHistory) {
                SupplementHistoryView()
            }
            .sheet(isPresented: $showCreateSheet) {
                SupplementEditSheet { _ in
                    Task { await loadData() }
                }
                .ledgerSheet()
            }
            .sheet(item: $editingSupplement) { supplement in
                SupplementEditSheet(supplement: supplement) { _ in
                    Task { await loadData() }
                }
                .ledgerSheet()
            }
            .refreshable { await loadData() }
            .task { await loadData() }
            #if DEBUG
            .onAppear {
                if StoreScreenshotSeed.presents("supplement-add") { showCreateSheet = true }
                if StoreScreenshotSeed.presents("supplement-history") { showsHistory = true }
            }
            #endif
            .alert(
                L10n.error,
                isPresented: .init(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })
            ) {
                Button(L10n.ok, role: .cancel) {}
            } message: {
                if let errorMessage { Text(errorMessage) }
            }
        }
    }

    // MARK: - Actions

    private func toggleSupplement(_ supplement: Supplement, isTaken: Bool) async {
        let dateString = DateFormatting.today
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        do {
            if isTaken {
                try await supplementRepository.unlogSupplement(id: supplement.id, date: dateString)
            } else {
                try await supplementRepository.logSupplement(id: supplement.id, date: dateString)
            }
        } catch {
            errorMessage = error.localizedDescription
        }
        withAnimation { loggedIds = supplementRepository.loggedSupplementIds(date: dateString) }
    }

    private func deleteSupplement(_ supplement: Supplement) async {
        do {
            try await supplementRepository.deleteSupplement(id: supplement.id)
        } catch {
            errorMessage = error.localizedDescription
        }
        supplements = supplementRepository.supplements()
        loggedIds.remove(supplement.id)
    }

    private func loadData() async {
        let dateString = DateFormatting.today
        supplements = supplementRepository.supplements()
        loggedIds = supplementRepository.loggedSupplementIds(date: dateString)
        isLoading = supplements.isEmpty
        do {
            try await supplementRepository.refresh()
            supplements = supplementRepository.supplements()
        } catch {
            if supplements.isEmpty {
                errorMessage = error.localizedDescription
            }
        }
        if let checklist = try? await supplementRepository.refreshChecklist(date: dateString) {
            loggedIds = Set(checklist.filter(\.taken).map(\.supplement.id))
        }
        isLoading = false
    }
}

// MARK: - Headline

/// How many of today's supplements are taken as the figure, with the
/// progress toward all of them, in the positive tone once complete.
private struct SupplementsHeadline: View {
    let taken: Int
    let total: Int

    private var progress: Double {
        total > 0 ? Double(taken) / Double(total) : 0
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text(verbatim: "\(taken)/\(total)")
                    .ledgerType(.figure)
                    .foregroundStyle(Ledger.ink)
                    .contentTransition(.numericText(value: Double(taken)))
                    .lineLimit(1)
                Text(L10n.ledgerBodyTakenToday)
                    .ledgerType(.unit)
                    .foregroundStyle(Ledger.ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            LedgerBar(value: progress, tint: Ledger.positive, height: 6)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(L10n.today)
        .accessibilityValue("\(taken)/\(total) \(L10n.ledgerBodyTakenToday)")
    }
}

// MARK: - Rows

/// The supplements of one group as list rows, each with its swipe actions.
private struct SupplementRows: View {
    let supplements: [Supplement]
    let loggedIds: Set<String>
    @Binding var expandedIds: Set<String>
    let onToggle: (Supplement, Bool) -> Void
    let onEdit: (Supplement) -> Void
    let onDelete: (Supplement) -> Void

    var body: some View {
        ForEach(supplements) { supplement in
            SupplementRow(
                supplement: supplement,
                isTaken: loggedIds.contains(supplement.id),
                isExpanded: expandedIds.contains(supplement.id),
                onToggle: { onToggle(supplement, loggedIds.contains(supplement.id)) },
                onExpand: {
                    withAnimation {
                        if expandedIds.contains(supplement.id) {
                            expandedIds.remove(supplement.id)
                        } else {
                            expandedIds.insert(supplement.id)
                        }
                    }
                }
            )
            .ledgerListRow()
            .ledgerGroupEnd(supplement.id == supplements.last?.id)
            .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                Button(role: .destructive) {
                    onDelete(supplement)
                } label: {
                    Label(L10n.delete, systemImage: "trash")
                }

                Button {
                    onEdit(supplement)
                } label: {
                    Label(L10n.edit, systemImage: "pencil")
                }
                .tint(Ledger.accent)
            }
            .contextMenu {
                Button {
                    onEdit(supplement)
                } label: {
                    Label(L10n.edit, systemImage: "pencil")
                }
                Button(role: .destructive) {
                    onDelete(supplement)
                } label: {
                    Label(L10n.delete, systemImage: "trash")
                }
            }
        }
    }
}

/// One supplement: the check, its name (struck through once taken) with the
/// dose, the schedule and time of day under it; a chevron opens the
/// ingredients of a combination.
private struct SupplementRow: View {
    let supplement: Supplement
    let isTaken: Bool
    let isExpanded: Bool
    let onToggle: () -> Void
    let onExpand: () -> Void

    @ScaledMetric(relativeTo: .subheadline) private var minHeight: CGFloat = 60

    private var hasIngredients: Bool {
        supplement.ingredients.count > 1
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 4) {
                // Everything except the expand/collapse control toggles "taken" —
                // nesting that control inside this button's label made it
                // unreachable on its own for VoiceOver, so it's a sibling instead.
                Button(action: onToggle) {
                    HStack(alignment: .center, spacing: 14) {
                        LedgerCheckbox(isOn: isTaken)
                        SupplementRowText(supplement: supplement, isTaken: isTaken)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .frame(minHeight: minHeight)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.ledgerPress)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(supplement.name)
                .accessibilityValue(isTaken ? L10n.taken : L10n.notTakenYet)
                .accessibilityAddTraits(.isButton)

                if hasIngredients {
                    LedgerIconButton(
                        systemImage: isExpanded ? "chevron.up" : "chevron.down",
                        accessibilityLabel: isExpanded ? L10n.collapse : L10n.expand,
                        tint: Ledger.secondary,
                        action: onExpand
                    )
                    .padding(.trailing, -10)
                }
            }

            if isExpanded, !supplement.ingredients.isEmpty {
                SupplementIngredients(ingredients: supplement.ingredients)
                    .padding(.leading, 36)
                    .padding(.bottom, 10)
                    .transition(.opacity.combined(with: .move(edge: .top)))
            }
        }
    }
}

private struct SupplementRowText: View {
    let supplement: Supplement
    let isTaken: Bool

    private var dosage: String {
        let ingredients = supplement.ingredients
        switch ingredients.count {
        case 0: return ""
        case 1: return ingredients[0].food.ingredientsText ?? ""
        default: return L10n.ledgerBodyIngredientCount(ingredients.count)
        }
    }

    private var scheduleLine: String {
        var parts = [scheduleLabel]
        if let time = supplement.timeOfDay {
            parts.append(Self.timeOfDayLabel(time))
        }
        return parts.joined(separator: " \u{00B7} ")
    }

    /// A supplement without a rule is a weekly one that has no day, which is never due.
    private var scheduleLabel: String {
        guard let rule = SupplementSchedule.rule(for: supplement) else {
            return supplement.scheduleType == .specificDays ? L10n.custom : L10n.weekly
        }
        return L10n.supplementScheduleLabel(rule)
    }

    static func timeOfDayLabel(_ time: String) -> String {
        switch time.lowercased() {
        case "morning": L10n.morning
        case "evening", "night": L10n.evening
        case "noon", "afternoon": L10n.noon
        case "anytime": L10n.anytime
        default: time.capitalized
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(supplement.name)
                    .ledgerType(.body)
                    .foregroundStyle(isTaken ? Ledger.secondary : Ledger.ink)
                    .strikethrough(isTaken, color: Ledger.secondary)
                    .lineLimit(2)
                if !dosage.isEmpty {
                    Text(dosage)
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                        .strikethrough(isTaken, color: Ledger.secondary)
                        .lineLimit(1)
                }
            }
            Text(scheduleLine)
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
                .lineLimit(2)
        }
        .padding(.vertical, 8)
    }
}

/// The ingredients of a combination supplement, each with its dose in mono.
private struct SupplementIngredients: View {
    let ingredients: [SupplementIngredient]

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(L10n.ingredients)
                .ledgerType(.eyebrow)
                .foregroundStyle(Ledger.secondary)
                .padding(.bottom, 4)
            ForEach(ingredients) { ingredient in
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Text(ingredient.food.name)
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.ink)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Text(ingredient.food.ingredientsText ?? "")
                        .ledgerType(.rowValue)
                        .foregroundStyle(Ledger.secondary)
                }
                .padding(.vertical, 6)
                .accessibilityElement(children: .combine)
            }
        }
    }
}
