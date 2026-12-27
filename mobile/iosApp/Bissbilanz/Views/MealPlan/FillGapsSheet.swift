import SwiftData
import SwiftUI

/// Suggests a dish for every meal of the week still to choose; "Accept all" plans them.
struct FillGapsSheet: View {
    @Environment(MealPlanRepository.self) private var repository
    @Environment(EntryRepository.self) private var entryRepository
    @Environment(FoodRepository.self) private var foodRepository
    @Environment(RecipeRepository.self) private var recipeRepository
    @Environment(GoalsRepository.self) private var goalsRepository
    @Environment(ChatStore.self) private var chatStore
    @Environment(AppModeManager.self) private var appMode
    @Environment(ConnectivityMonitor.self) private var connectivity
    @Environment(\.modelContext) private var modelContext
    @Environment(\.dismiss) private var dismiss

    let onAccepted: () -> Void

    @State private var model: FillGapsModel
    @State private var chatRoute: ChatRoute?
    @State private var errorMessage: String?
    @State private var isAccepted = false

    init(weekStart: String, onAccepted: @escaping () -> Void = {}) {
        self.onAccepted = onAccepted
        _model = State(initialValue: FillGapsModel(weekStart: weekStart))
    }

    private var showsAssistant: Bool {
        !appMode.isLocal && chatStore.unavailableNotice == nil
    }

    private var hasNothing: Bool {
        model.picks.isEmpty && model.candidates.isEmpty
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                content
                    .padding(.horizontal, Ledger.Metric.screenPadding)
                    .padding(.bottom, 24)
            }
            .ledgerScreenBackground()
            .safeAreaInset(edge: .bottom) {
                if !model.isLoading, !hasNothing {
                    bottomBar
                }
            }
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(item: $chatRoute) { route in
                ChatConversationView(route: route) { next in
                    chatRoute = next
                }
                .id(route.id)
            }
            .alert(
                L10n.error,
                isPresented: .init(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })
            ) {
                Button(L10n.ok, role: .cancel) {}
            } message: {
                if let errorMessage { Text(errorMessage) }
            }
        }
        // Again when the plan changes, as after a round with the assistant.
        .task(id: repository.revision) { await load() }
    }

    private func load() async {
        guard !isAccepted else { return }
        if model.isLoading { await backfill() }
        guard !Task.isCancelled else { return }
        await model.load(
            context: modelContext, repository: repository, foods: foodRepository, recipes: recipeRepository,
            calorieGoal: goalsRepository.goals()?.calorieGoal
        )
    }

    /// Best effort and a few seconds at most: without the server the suggestion is made
    /// of what is on the device. Today's entries belong to Today's own refresh.
    private func backfill() async {
        guard !appMode.isLocal, connectivity.isOnline else { return }
        let work = Task {
            try? await entryRepository.refreshRange(
                startDate: DateFormatting.isoDay(daysBefore: 89), endDate: DateFormatting.isoDay(daysBefore: 1)
            )
            guard !Task.isCancelled else { return }
            try? await foodRepository.mirrorAll()
            guard !Task.isCancelled else { return }
            try? await recipeRepository.refresh()
        }
        let limit = Task {
            try? await Task.sleep(for: .seconds(6))
            work.cancel()
        }
        await work.value
        limit.cancel()
    }

    private var content: some View {
        VStack(alignment: .leading, spacing: 24) {
            LedgerScreenHeader(eyebrow: eyebrow, title: L10n.fillTitle) {
                Button(L10n.close) { dismiss() }
                    .buttonStyle(.ledgerQuiet)
            }
            .padding(.top, 8)
            FillRulesSection(rules: model.rules, mealTypes: model.mealTypes) { rules in
                Task { await model.setRules(rules) }
            }
            if model.isLoading {
                LoadingView()
            } else {
                suggestion
            }
        }
    }

    private var eyebrow: String? {
        model.week.map { L10n.fillEyebrow(week: $0.isoWeek, gaps: model.slots.count) }
    }

    @ViewBuilder private var suggestion: some View {
        if hasNothing {
            LedgerFormNote(L10n.fillNothing)
        } else {
            FillSuggestionSection(model: model)
            if let summary = model.summary {
                FillSummarySection(summary: summary, goals: goalsRepository.goals())
            }
        }
        if showsAssistant, let week = model.week {
            Button(L10n.fillAskAssistant) {
                chatRoute = chatStore.startNewChat(carrying: L10n.fillAssistantDraft(
                    from: BalanceText.longDay(week.start), to: BalanceText.longDay(week.end)
                ))
            }
            .buttonStyle(.ledgerTertiary)
        }
    }

    private var bottomBar: some View {
        LedgerBottomBar {
            HStack(spacing: 12) {
                Button(L10n.fillShuffle) {
                    Task { await model.shuffle() }
                }
                .buttonStyle(.ledgerSecondaryWide)
                Button(L10n.fillAcceptAll) { accept() }
                    .buttonStyle(.ledgerPrimaryWide)
                    .disabled(model.picks.isEmpty)
            }
            .controlSize(.large)
        }
    }

    private func accept() {
        do {
            isAccepted = true
            try model.accept(into: repository)
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            dismiss()
            onAccepted()
        } catch {
            isAccepted = false
            ErrorReporter.capture(error, context: ["operation": "FillGapsSheet.accept"])
            errorMessage = L10n.mealPlanSaveFailed
        }
    }
}
