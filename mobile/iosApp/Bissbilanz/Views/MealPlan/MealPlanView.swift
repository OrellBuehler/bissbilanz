import SwiftData
import SwiftUI

/// The week's meal plan: the average planned day against the calorie goal, the
/// shopping list, then one ledger per day with a row per planned meal and the
/// default meals still to choose.
struct MealPlanView: View {
    @Environment(MealPlanRepository.self) private var repository
    @Environment(GoalsRepository.self) private var goalsRepository
    @Environment(FoodRepository.self) private var foodRepository
    @Environment(RecipeRepository.self) private var recipeRepository
    @Environment(\.modelContext) private var modelContext
    @Environment(\.scenePhase) private var scenePhase
    /// Pushed (Settings, Today) rather than a tab root: the native bar stays
    /// then, with its back button.
    @Environment(\.isPresented) private var isPresented

    @State private var weekStart = MealPlanRepository.weekStart(DateFormatting.today)
    @State private var mealOrder = WidgetSnapshotWriter.standardMealTypes
    @State private var planRequest: PlanRequest?
    @State private var openedMeal: PlannedMeal?
    @State private var showList = false
    @State private var showCreateList = false
    @State private var balance: PlanBalanceResult?
    @State private var showBalance = false
    @State private var showFill = false
    @State private var toastMessage: String?

    private var currentWeekStart: String {
        MealPlanRepository.weekStart(DateFormatting.today)
    }

    var body: some View {
        ScrollView {
            content
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.top, isPresented ? 12 : 8)
                .padding(.bottom, 32)
        }
        .ledgerScreenBackground()
        .ledgerStatusBarBackground()
        .navigationTitle(L10n.mealPlanTitle)
        .navigationBarTitleDisplayMode(.inline)
        .ledgerNavigationBar(isRoot: !isPresented)
        .ledgerToolbarActions {
            if isPresented {
                actions
            }
        }
        .refreshable { await Task { await refresh() }.value }
        .task(id: weekStart) {
            mealOrder = WidgetSnapshotWriter.mealTypes(context: modelContext)
            await refresh()
        }
        .task(id: "\(weekStart)|\(repository.revision)") { await loadBalance() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active {
                Task { await refresh() }
            }
        }
        .navigationDestination(isPresented: $showList) {
            ShoppingListView()
        }
        .navigationDestination(isPresented: $showBalance) {
            MealPlanBalanceView(weekStart: weekStart)
        }
        .sheet(isPresented: $showFill) {
            FillGapsSheet(weekStart: weekStart)
                .ledgerSheet()
        }
        .sheet(item: $planRequest) { request in
            NavigationStack {
                FoodSearchView(date: request.date, initialMealType: request.mealType, plan: request)
            }
            .ledgerSheet()
        }
        .sheet(item: $openedMeal) { meal in
            PlannedMealSheet(meal: meal)
                .ledgerSheet()
        }
        .sheet(isPresented: $showCreateList) {
            ShoppingCreateSheet(weekStart: weekStart, fromList: false) {
                toastMessage = L10n.shoppingCreated
                showList = true
            }
            .ledgerSheet()
        }
        .toast(message: $toastMessage)
    }

    private var content: some View {
        let meals = repository.mealsAround(weekStart)
        let week = try? MealPlanRules.planWeek(meals: meals, date: weekStart)
        return VStack(alignment: .leading, spacing: 22) {
            header(week)
            if let week {
                weekContent(week, meals: meals)
            }
        }
    }

    @ViewBuilder
    private func weekContent(_ week: MealPlanWeek, meals: [PlannedMeal]) -> some View {
        let weekMeals = meals.filter { $0.date >= week.start && $0.date <= week.end }
        if let average = week.average {
            MealPlanHero(calories: average.calories, goal: goalsRepository.goals()?.calorieGoal)
        }
        if let balance, !balance.groups.isEmpty {
            balanceRow(balance)
        }
        actionButtons(weekMeals: weekMeals, meals: meals)
        if weekMeals.isEmpty, hasMeals(meals, weekOf: MealPlanRepository.shifted(weekStart, by: -7)) {
            LedgerEmptyState(title: L10n.mealPlanEmptyWeek) {
                Button(L10n.mealPlanCopyPrevious) { copy(fromOffset: -7, toOffset: 0) }
                    .buttonStyle(.ledgerSecondary)
            }
        }
        ForEach(MealPlanText.sections(week: week, meals: meals, today: DateFormatting.today, mealOrder: mealOrder)) {
            section in
            MealPlanDayView(
                section: section,
                onAdd: { plan(on: section.date, mealType: $0) },
                onOpen: { openedMeal = $0 }
            )
        }
    }

    private func plan(on date: String, mealType: String) {
        planRequest = PlanRequest(date: date, mealType: FillGapsModel.name(mealType, among: mealOrder))
    }

    private func balanceRow(_ balance: PlanBalanceResult) -> some View {
        Button {
            showBalance = true
        } label: {
            LedgerRowFrame {
                HStack(spacing: 8) {
                    LedgerRowLabel(label: L10n.balanceTitle)
                    LedgerRowValue(text: L10n.balanceScore(balance.met, of: balance.groups.count), isNumeric: true)
                    LedgerRowMark(systemImage: "chevron.right")
                }
            }
        }
        .buttonStyle(.ledgerPress)
    }

    private func actionButtons(weekMeals: [PlannedMeal], meals: [PlannedMeal]) -> some View {
        HStack(spacing: 12) {
            Button(L10n.shoppingTitle) { openShopping(weekMeals) }
                .buttonStyle(.ledgerPrimaryWide)
            if FillGapsModel.hasGaps(in: meals, weekStart: weekStart, mealTypes: mealOrder) {
                Button(L10n.fillTitle) { showFill = true }
                    .buttonStyle(.ledgerSecondaryWide)
            }
        }
        .controlSize(.large)
    }

    private func loadBalance() async {
        let meals = FillGapsModel.planned(repository, weekStart: weekStart)
        let result = await MealPlanBalanceView.balance(
            meals: meals, weekStart: weekStart, foods: foodRepository, recipes: recipeRepository
        )
        guard !Task.isCancelled else { return }
        balance = result
    }

    /// Pushed, the native bar has the title already.
    @ViewBuilder
    private func header(_ week: MealPlanWeek?) -> some View {
        if !isPresented {
            LedgerScreenHeader(eyebrow: week.map { MealPlanText.weekEyebrow($0) }) {
                currentWeekLink(LedgerTitle(L10n.mealPlanTitle))
            } trailing: {
                actions
            }
        } else if let week {
            currentWeekLink(
                Text(MealPlanText.weekEyebrow(week))
                    .ledgerType(.eyebrow)
                    .foregroundStyle(Ledger.secondary)
                    .frame(minHeight: Ledger.Metric.touchTarget)
            )
            .padding(.vertical, -12)
        }
    }

    @ViewBuilder
    private func currentWeekLink(_ label: some View) -> some View {
        if weekStart == currentWeekStart {
            label
        } else {
            Button {
                weekStart = currentWeekStart
            } label: {
                label
            }
            .buttonStyle(.ledgerPress)
            .accessibilityHint(L10n.mealPlanCurrentWeek)
        }
    }

    private var actions: some View {
        HStack(spacing: 2) {
            LedgerIconButton(systemImage: "chevron.left", accessibilityLabel: L10n.mealPlanPreviousWeek) {
                weekStart = MealPlanRepository.shifted(weekStart, by: -7)
            }
            LedgerIconButton(systemImage: "chevron.right", accessibilityLabel: L10n.mealPlanNextWeek) {
                weekStart = MealPlanRepository.shifted(weekStart, by: 7)
            }
            Menu {
                Button {
                    copy(fromOffset: 0, toOffset: 7)
                } label: {
                    Label(L10n.mealPlanCopyNext, systemImage: "arrow.right.doc.on.clipboard")
                }
                Button {
                    copy(fromOffset: -7, toOffset: 0)
                } label: {
                    Label(L10n.mealPlanCopyPrevious, systemImage: "doc.on.doc")
                }
                Button {
                    showList = true
                } label: {
                    Label(L10n.mealPlanOpenList, systemImage: "cart")
                }
            } label: {
                LedgerIconGlyph(systemImage: "ellipsis")
            }
            .accessibilityLabel(L10n.more)
        }
    }

    private func hasMeals(_ meals: [PlannedMeal], weekOf date: String) -> Bool {
        let end = MealPlanRepository.shifted(date, by: 6)
        return meals.contains { $0.date >= date && $0.date <= end }
    }

    private func openShopping(_ weekMeals: [PlannedMeal]) {
        if weekMeals.contains(where: { !$0.logged }) {
            showCreateList = true
        } else {
            showList = true
        }
    }

    private func copy(fromOffset: Int, toOffset: Int) {
        do {
            let count = try repository.copyWeek(
                from: MealPlanRepository.shifted(weekStart, by: fromOffset),
                to: MealPlanRepository.shifted(weekStart, by: toOffset)
            )
            toastMessage = count == 0 ? L10n.mealPlanNothingToCopy : L10n.mealPlanCopied(count)
        } catch {
            ErrorReporter.capture(error, context: ["operation": "MealPlanView.copyWeek"])
            toastMessage = L10n.mealPlanSaveFailed
        }
    }

    private func refresh() async {
        let range = MealPlanRepository.weeksAround(weekStart)
        do {
            try await repository.refresh(from: range.from, to: range.to)
        } catch {
            ErrorReporter.addBreadcrumb("Meal plan refresh failed", category: "sync", data: [
                "reason": ErrorReporter.reason(for: error)
            ])
        }
    }
}

/// The calories of an average planned day against the goal, without the
/// activity bonus: nothing has been burned on a day that is still to come.
private struct MealPlanHero: View {
    let calories: Double
    let goal: Double?

    var body: some View {
        let figure = CaloriesLeft(eaten: calories, goal: goal ?? 0)
        if figure.hasGoal {
            let value = "\(abs(figure.left))"
            LedgerHeroNumber(
                value: "\(figure.eaten)",
                unit: L10n.mealPlanPerDay,
                type: .figure,
                progress: Double(figure.eaten) / Double(figure.goal),
                barTint: figure.isOver ? Ledger.destructive : Ledger.accent,
                leadingCaption: figure.isOver
                    ? L10n.mealPlanCaloriesOver(value) : L10n.mealPlanCaloriesFree(value),
                trailingCaption: L10n.ledgerGoal("\(figure.goal)"),
                progressLabel: L10n.ledgerCaloriesProgress,
                progressValue: L10n.progressOfGoal(current: "\(figure.eaten)", goal: "\(figure.goal)", unit: "kcal")
            )
        } else {
            LedgerHeroNumber(value: "\(figure.eaten)", unit: L10n.mealPlanPerDay, type: .figure)
        }
    }
}

private struct MealPlanDayView: View {
    let section: MealPlanDaySection
    let onAdd: (String) -> Void
    let onOpen: (PlannedMeal) -> Void

    private var title: String {
        let day = MealPlanText.day(section.date)
        return section.date == DateFormatting.today ? "\(day) \u{00B7} \(L10n.today)" : day
    }

    /// The day's first meal still to choose, else the one the clock suggests.
    private var firstOpenMealType: String {
        section.rows.first { $0.content == .empty }?.mealType ?? MealTiming.mealForCurrentTime()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(title) {
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    if section.calories > 0 {
                        LedgerSectionTotal(MacroFormat.kcal(section.calories))
                    }
                    LedgerAddButton(accessibilityLabel: L10n.mealPlanAddTo(MealPlanText.day(section.date))) {
                        onAdd(firstOpenMealType)
                    }
                    .padding(.vertical, -14)
                    .padding(.trailing, -12)
                }
            }
            ForEach(section.rows) { row in
                MealPlanRowView(row: row, onChoose: { onAdd(row.mealType) }, onOpen: onOpen)
                    .ledgerDivider(row.id != section.rows.last?.id)
            }
        }
    }
}

private struct MealPlanRowView: View {
    let row: MealPlanRow
    let onChoose: () -> Void
    let onOpen: (PlannedMeal) -> Void

    @ScaledMetric(relativeTo: .subheadline) private var labelWidth: CGFloat = 58

    var body: some View {
        Button {
            switch row.content {
            case let .meal(meal, _): onOpen(meal)
            case .empty: onChoose()
            }
        } label: {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(row.showsMealType ? L10n.mealPlanMealName(row.mealType) : "")
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                    .frame(width: labelWidth, alignment: .leading)
                content
            }
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: Ledger.Metric.rowHeight, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(spoken)
        .accessibilityAddTraits(.isButton)
    }

    @ViewBuilder private var content: some View {
        switch row.content {
        case let .meal(meal, caption):
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(meal.name)
                        .ledgerType(.bodyDense)
                        .foregroundStyle(meal.logged ? Ledger.secondary : Ledger.ink)
                        .lineLimit(2)
                    if let stars = Rating.stars(meal.rating) {
                        RatingMark(stars: stars)
                    }
                }
                if !caption.isEmpty {
                    HStack(spacing: 4) {
                        if meal.logged {
                            Image(systemName: "checkmark")
                                .font(.ledger(.caption2, weight: .semibold))
                        }
                        Text(caption)
                            .ledgerType(.label)
                    }
                    .foregroundStyle(Ledger.secondary)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if let calories = meal.totalCalories {
                Text(MacroFormat.kcal(calories))
                    .ledgerType(.rowValue)
                    .foregroundStyle(Ledger.secondary)
                    .fixedSize()
            }
        case .empty:
            Text(L10n.mealPlanChoose)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.tertiary)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private var spoken: String {
        var parts = [L10n.mealPlanMealName(row.mealType)]
        switch row.content {
        case let .meal(meal, caption):
            parts.append(meal.name)
            if let stars = Rating.stars(meal.rating) { parts.append(L10n.ratingSpoken(stars)) }
            if !caption.isEmpty { parts.append(caption) }
            if let calories = meal.totalCalories { parts.append("\(MacroFormat.kcal(calories)) kcal") }
        case .empty:
            parts.append(L10n.mealPlanChoose)
        }
        return parts.joined(separator: ", ")
    }
}
