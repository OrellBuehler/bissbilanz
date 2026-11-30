import Charts
import shared
import SwiftUI

struct InsightsView: View {
    /// The four tabs, mirroring Android's grouping so a card lives in the same
    /// place on both platforms.
    private enum Tab: String, Hashable {
        case overview, nutrition, weight, sleep
    }

    /// Overview, except in a store screenshot run that asks for another tab.
    private static var initialTab: Tab {
        #if DEBUG
        if StoreScreenshotSeed.isRequested,
           let raw = UserDefaults.standard.string(forKey: StoreScreenshotSeed.insightsTabKey),
           let tab = Tab(rawValue: raw)
        {
            return tab
        }
        #endif
        return .overview
    }

    @Environment(BissbilanzAPI.self) private var api
    @Environment(\.modelContext) private var modelContext
    @Environment(EntryRepository.self) private var entryRepository
    @Environment(FoodRepository.self) private var foodRepository
    @Environment(AppModeManager.self) private var appModeManager

    @State private var weeklyStats: MacroTotals?
    @State private var monthlyStats: MacroTotals?
    @State private var streaks: StreaksResponse?
    @State private var topFoods: [TopFoodEntry] = []
    @State private var dailyStats: [DailyStatsEntry] = []
    @State private var mealBreakdown: [MealBreakdownEntry] = []
    @State private var calendarDays: [CalendarDay] = []
    @State private var goals: Goals?
    @State private var selectedRange = 7
    @State private var isLoading = true
    @State private var calendarMonth = Date()
    @State private var selectedTab: Tab = InsightsView.initialTab
    @State private var analytics = InsightsAnalyticsModel()
    @State private var macroSources: MacroKind?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.accessibilityDifferentiateWithoutColor) private var differentiateWithoutColor
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.colorSchemeContrast) private var colorSchemeContrast

    var body: some View {
        NavigationStack {
            // One scroll view directly under the navigation stack, with the
            // pickers as its pinned section header: the large title sits above
            // them and collapses on scroll, and they then stick below the bar.
            // A top safe-area inset instead pushed the title underneath them.
            ScrollView {
                LazyVStack(spacing: 0, pinnedViews: [.sectionHeaders]) {
                    Section {
                        tabContent
                            .padding([.horizontal, .bottom])
                            .padding(.top, 8)
                    } header: {
                        VStack(spacing: 12) {
                            dateRangePicker
                            tabPicker
                        }
                        .padding(.horizontal)
                        .padding(.vertical, 8)
                        .background(Brand.background)
                    }
                }
            }
            .brandScreen()
            .refreshable { await refresh() }
            .navigationTitle(L10n.insights)
            .task { await loadAll() }
            .sheet(item: $macroSources) { macro in
                MacroSourcesSheet(days: selectedRange, dailyStats: dailyStats, macro: macro)
            }
        }
    }

    @ViewBuilder
    private var tabContent: some View {
        switch selectedTab {
        case .overview: overviewContent
        case .nutrition: analyticsTab { NutritionInsightsTab(bundle: $0) }
        case .weight: analyticsTab { WeightInsightsTab(bundle: $0) }
        case .sleep: analyticsTab { SleepInsightsTab(bundle: $0) }
        }
    }

    private func refresh() async {
        if selectedTab == .overview {
            await loadAll()
        } else {
            await analytics.refresh(context: modelContext, entries: entryRepository, foods: foodRepository)
        }
    }

    private var tabPicker: some View {
        Picker(L10n.insights, selection: $selectedTab.animation(reduceMotion ? nil : .default)) {
            Text(L10n.insightsTabOverview).tag(Tab.overview)
            Text(L10n.insightsTabNutrition).tag(Tab.nutrition)
            Text(L10n.weightWidgetTitle).tag(Tab.weight)
            Text(L10n.sleepSectionTitle).tag(Tab.sleep)
        }
        .pickerStyle(.segmented)
    }

    /// The analytics tabs all share one bundle; whichever is opened first pays
    /// for the computation and the rest read the memoised result.
    private func analyticsTab<Content: View>(
        @ViewBuilder content: @escaping (InsightsBundle) -> Content
    ) -> some View {
        VStack(spacing: 16) {
            if let bundle = analytics.bundle {
                content(bundle)
            } else if analytics.isLoading {
                LoadingView()
            } else {
                CardView { InsightEmptyState() }
            }
        }
        .task(id: selectedRange) {
            analytics.range = InsightsAnalyticsModel.Window(rawValue: selectedRange) ?? .month
            await analytics.load(context: modelContext, entries: entryRepository, foods: foodRepository)
        }
    }

    /// One page of range-dependent cards. This used to be a 3-page paging
    /// TabView rendering the same heavy charts three times, which dropped
    /// frames on every swipe; the segmented picker already switches the
    /// range, so one page is enough and scrolls smoothly.
    private var overviewContent: some View {
        VStack(spacing: 16) {
            if isLoading {
                LoadingView()
            } else {
                if appModeManager.isLocal {
                    // Weekly/monthly stats, streaks, top foods and the meal
                    // breakdown are all server-computed; the analytics tabs
                    // are not, and work offline.
                    CardView { InsightEmptyState(message: L10n.insightsMoreWithAccount) }
                }
                // Streaks are overall rather than range-dependent, but they
                // belong to the overview rather than above the tab picker.
                streaksCard
                calorieTrendChart
                macroTrendsCard
                macroRadarCard
                mealBreakdownChart
                goalAchievementCard
                calendarHeatmapCard
                comparisonCard
                topFoodsCard
            }
        }
    }

    // MARK: - Date Range Picker

    private var dateRangePicker: some View {
        Picker(L10n.period, selection: $selectedRange) {
            Text("7d").tag(7)
            Text("30d").tag(30)
            Text("90d").tag(90)
        }
        .pickerStyle(.segmented)
        .onChange(of: selectedRange) { _, _ in
            Task { await loadChartData() }
        }
    }

    // MARK: - Calorie Trend Chart

    @ViewBuilder
    private var calorieTrendChart: some View {
        if !dailyStats.isEmpty {
            CardView {
                VStack(alignment: .leading, spacing: 8) {
                    Label(L10n.caloriesTrend, systemImage: "chart.xyaxis.line")
                        .font(.ledger(.headline))

                    Chart(dailyStats, id: \.date) { stat in
                        LineMark(
                            x: .value("Date", DateFormatting.date(from: stat.date) ?? Date()),
                            y: .value("Calories", stat.calories)
                        )
                        .foregroundStyle(accessibleColor(.calories))
                        .interpolationMethod(.catmullRom)

                        if let goal = goals?.calorieGoal {
                            RuleMark(y: .value("Goal", goal))
                                .foregroundStyle(.gray.opacity(0.5))
                                .lineStyle(StrokeStyle(dash: [5, 5]))
                                .accessibilityLabel(L10n.dailyGoals)
                                .accessibilityValue(MacroFormat.kcal(goal))
                        }
                    }
                    .frame(height: 200)
                    .chartYAxis {
                        AxisMarks(position: .leading)
                    }
                    .accessibilityLabel(L10n.caloriesTrend)
                    .accessibilityValue(seriesSummary(dailyStats.map(\.calories), unit: L10n.calories))
                }
            }
        }
    }

    /// A compact spoken summary read as a chart's accessibility value —
    /// Swift Charts already exposes each point to VoiceOver individually, but
    /// this gives an overview before swiping through every day.
    private func seriesSummary(_ values: [Double], unit: String) -> String {
        guard !values.isEmpty else { return L10n.noEntries }
        let average = values.reduce(0, +) / Double(values.count)
        return L10n.chartAverageValue(MacroFormat.kcal(average), unit: unit)
    }

    // MARK: - Meal Breakdown Pie Chart

    /// Meals with a finite, positive calorie share. `SectorMark` divides each
    /// angle by the total, so an all-zero (or NaN) breakdown makes Charts
    /// build a sector path from NaN and trap inside `Path.roundedSector` —
    /// that was the "90d then back to 7d" crash on an empty week.
    private var plottableMealBreakdown: [MealBreakdownEntry] {
        let meals = mealBreakdown.filter { $0.calories.isFinite && $0.calories > 0 }
        let total = meals.reduce(0.0) { $0 + $1.calories }
        return total.isFinite ? meals : []
    }

    @ViewBuilder
    private var mealBreakdownChart: some View {
        let meals = plottableMealBreakdown
        if !meals.isEmpty {
            CardView {
                VStack(alignment: .leading, spacing: 8) {
                    Label(L10n.mealBreakdown, systemImage: "chart.pie")
                        .font(.ledger(.headline))

                    Chart(meals, id: \.mealType) { meal in
                        SectorMark(
                            angle: .value("Calories", meal.calories),
                            innerRadius: .ratio(0.5)
                        )
                        .foregroundStyle(mealColor(meal.mealType))
                        .accessibilityLabel(L10n.mealName(meal.mealType))
                        .accessibilityValue(MacroFormat.kcal(meal.calories) + " " + L10n.insightsKcalUnit)
                        .annotation(position: .overlay) {
                            Text(L10n.mealName(meal.mealType))
                                .font(.ledger(.caption2))
                                .foregroundStyle(.white)
                        }
                    }
                    .frame(height: 200)
                    // A sector animating away makes Charts build a NaN path; rebuild instead.
                    .id(meals.map(\.mealType).joined(separator: "|"))
                    .transaction { $0.animation = nil }
                    .accessibilityLabel(L10n.mealBreakdown)
                }
            }
        }
    }

    // MARK: - Streaks

    @ViewBuilder
    private var streaksCard: some View {
        if let streaks {
            CardView {
                HStack(spacing: 16) {
                    Label(L10n.streaks, systemImage: "flame")
                        .font(.ledger(.subheadline))
                        .fontWeight(.semibold)
                    Spacer()
                    streakStat(streaks.currentStreak, label: L10n.currentStreak, color: accessibleColor(.calories))
                    streakStat(streaks.longestStreak, label: L10n.longestStreak, color: accessibleColor(.fiber))
                }
            }
        }
    }

    private func streakStat(_ value: Int, label: String, color: Color) -> some View {
        HStack(spacing: 4) {
            Text("\(value)")
                .font(.ledger(.headline))
                .fontWeight(.bold)
                .monospacedDigit()
                .foregroundStyle(color)
            Text(label)
                .font(.ledger(.caption))
                .foregroundStyle(.secondary)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
        .accessibilityValue("\(value)")
    }

    // MARK: - Macro Trends

    @ViewBuilder
    private var macroTrendsCard: some View {
        if !dailyStats.isEmpty {
            CardView {
                VStack(alignment: .leading, spacing: 12) {
                    Label(L10n.macroTrends, systemImage: "chart.xyaxis.line")
                        .font(.ledger(.headline))

                    macroTrendRow(
                        L10n.protein,
                        data: dailyStats.map { ($0.date, $0.protein) },
                        unit: "g",
                        color: accessibleColor(.protein)
                    )
                    macroTrendRow(
                        L10n.carbs,
                        data: dailyStats.map { ($0.date, $0.carbs) },
                        unit: "g",
                        color: accessibleColor(.carbs)
                    )
                    macroTrendRow(
                        L10n.fat,
                        data: dailyStats.map { ($0.date, $0.fat) },
                        unit: "g",
                        color: accessibleColor(.fat)
                    )
                    macroTrendRow(
                        L10n.fiber,
                        data: dailyStats.map { ($0.date, $0.fiber) },
                        unit: "g",
                        color: accessibleColor(.fiber)
                    )
                }
            }
        }
    }

    private func macroTrendRow(_ label: String, data: [(String, Double)], unit: String, color: Color) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(label)
                    .font(.ledger(.caption))
                    .fontWeight(.semibold)
                    .foregroundStyle(color)
                Spacer()
                let avg = data.isEmpty ? 0.0 : data.map(\.1).reduce(0, +) / Double(data.count)
                Text("\(L10n.average): \(Int(avg)) \(unit)")
                    .font(.ledger(.caption2))
                    .foregroundStyle(.secondary)
            }

            Chart(data, id: \.0) { item in
                LineMark(
                    x: .value("Date", DateFormatting.date(from: item.0) ?? Date()),
                    y: .value(label, item.1)
                )
                .foregroundStyle(color)
                .interpolationMethod(.catmullRom)
            }
            .chartYAxis(.hidden)
            .chartXAxis(.hidden)
            .frame(height: 50)
            // The average is already spoken via the caption above; this
            // sparkline is decorative on its own.
            .accessibilityHidden(true)
        }
        .accessibilityElement(children: .combine)
    }

    // MARK: - Macro Radar Chart

    @ViewBuilder
    private var macroRadarCard: some View {
        if let goals, !dailyStats.isEmpty {
            let avgP = dailyStats.map(\.protein).reduce(0, +) / Double(dailyStats.count)
            let avgC = dailyStats.map(\.carbs).reduce(0, +) / Double(dailyStats.count)
            let avgF = dailyStats.map(\.fat).reduce(0, +) / Double(dailyStats.count)
            let avgFb = dailyStats.map(\.fiber).reduce(0, +) / Double(dailyStats.count)

            let axes: [(String, Double, Color)] = [
                (L10n.protein, goals.proteinGoal > 0 ? avgP / goals.proteinGoal : 0, accessibleColor(.protein)),
                (L10n.carbs, goals.carbGoal > 0 ? avgC / goals.carbGoal : 0, accessibleColor(.carbs)),
                (L10n.fat, goals.fatGoal > 0 ? avgF / goals.fatGoal : 0, accessibleColor(.fat)),
                (L10n.fiber, goals.fiberGoal > 0 ? avgFb / goals.fiberGoal : 0, accessibleColor(.fiber)),
            ]

            CardView {
                VStack(alignment: .leading, spacing: 12) {
                    Label(L10n.macroBalance, systemImage: "diamond")
                        .font(.ledger(.headline))

                    MacroRadarView(axes: axes)
                        .frame(height: 200)

                    // The radar says how far off a macro is, not why: each
                    // button lists the foods that contributed the most of it.
                    LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 8) {
                        ForEach(MacroKind.allCases) { macro in
                            Button {
                                macroSources = macro
                            } label: {
                                HStack(spacing: 4) {
                                    Text(macro.label)
                                        .lineLimit(1)
                                        .minimumScaleFactor(0.8)
                                    Spacer(minLength: 0)
                                    Image(systemName: "chevron.right")
                                        .imageScale(.small)
                                        .accessibilityHidden(true)
                                }
                                .frame(maxWidth: .infinity)
                            }
                            .buttonStyle(.ledgerSecondary)
                            .tint(macro.color)
                            .accessibilityHint(L10n.macroSourcesHint)
                        }
                    }
                }
            }
        }
    }

    // MARK: - Goal Achievement

    @ViewBuilder
    private var goalAchievementCard: some View {
        if let goals, !dailyStats.isEmpty {
            let totalDays = dailyStats.count
            let calHit = dailyStats
                .filter { $0.calories <= goals.calorieGoal * 1.05 && $0.calories >= goals.calorieGoal * 0.9 }.count
            let proteinHit = dailyStats.filter { $0.protein >= goals.proteinGoal * 0.9 }.count
            let carbsHit = dailyStats.filter { $0.carbs <= goals.carbGoal * 1.1 }.count
            let fatHit = dailyStats.filter { $0.fat <= goals.fatGoal * 1.1 }.count
            let fiberHit = dailyStats.filter { $0.fiber >= goals.fiberGoal * 0.9 }.count

            CardView {
                VStack(alignment: .leading, spacing: 14) {
                    Label(L10n.goalAchievement, systemImage: "target")
                        .font(.ledger(.headline))

                    Text("\(L10n.daysWithinGoal) (\(totalDays) \(L10n.dayPeriod))")
                        .font(.ledger(.caption))
                        .foregroundStyle(.secondary)

                    VStack(spacing: 14) {
                        goalBar(L10n.calories, hit: calHit, total: totalDays, color: accessibleColor(.calories))
                        goalBar(L10n.protein, hit: proteinHit, total: totalDays, color: accessibleColor(.protein))
                        goalBar(L10n.carbs, hit: carbsHit, total: totalDays, color: accessibleColor(.carbs))
                        goalBar(L10n.fat, hit: fatHit, total: totalDays, color: accessibleColor(.fat))
                        goalBar(L10n.fiber, hit: fiberHit, total: totalDays, color: accessibleColor(.fiber))
                    }
                }
            }
        }
    }

    private func goalBar(_ label: String, hit: Int, total: Int, color: Color) -> some View {
        let pct = total > 0 ? Double(hit) / Double(total) : 0

        return HStack(spacing: 10) {
            Text(label)
                .font(.ledger(.subheadline))
                .fontWeight(.semibold)
                .foregroundStyle(color)
                .frame(width: 76, alignment: .leading)

            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    RoundedRectangle(cornerRadius: 6)
                        .fill(Color(.systemGray5))
                    RoundedRectangle(cornerRadius: 6)
                        .fill(color)
                        .frame(width: geo.size.width * min(pct, 1))
                }
            }
            .frame(height: 14)
            .accessibilityHidden(true)

            Text("\(Int(pct * 100))%")
                .font(.ledger(.subheadline))
                .fontWeight(.bold)
                .monospacedDigit()
                .lineLimit(1)
                // Wide enough that "100%" renders at full size like the rest, so
                // the column never wraps to a second line or shrinks at 100%.
                .minimumScaleFactor(0.8)
                .frame(width: 60, alignment: .trailing)
        }
        .accessibilityElement(children: .combine)
    }

    // MARK: - Calendar Heatmap

    private var calendarHeatmapCard: some View {
        CardView {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Label(L10n.calendarHeatmap, systemImage: "calendar")
                        .font(.ledger(.headline))
                    Spacer()
                    Button {
                        calendarMonth = calendarMonth.adding(months: -1)
                        Task { await loadCalendar() }
                    } label: {
                        Image(systemName: "chevron.left")
                    }
                    .accessibilityLabel(L10n.previousMonth)
                    Text(DateFormatting.monthYear(from: calendarMonth))
                        .font(.ledger(.caption))
                        .fontWeight(.medium)
                    Button {
                        calendarMonth = calendarMonth.adding(months: 1)
                        Task { await loadCalendar() }
                    } label: {
                        Image(systemName: "chevron.right")
                    }
                    .accessibilityLabel(L10n.nextMonth)
                }

                // Headers and day cells share one column set so the weekday
                // labels line up exactly with the cells beneath them.
                let gridColumns = Array(repeating: GridItem(.flexible(), spacing: 2), count: 7)

                // Weekday headers
                LazyVGrid(columns: gridColumns, spacing: 2) {
                    ForEach(Array(L10n.weekdayHeaders.enumerated()), id: \.offset) { _, header in
                        Text(header)
                            .font(.ledger(.caption2))
                            .fontWeight(.medium)
                            .foregroundStyle(.secondary)
                    }
                }

                // Calendar grid
                let dayMap = Dictionary(calendarDays.map { ($0.date, $0) }, uniquingKeysWith: { first, _ in first })

                LazyVGrid(columns: gridColumns, spacing: 2) {
                    ForEach(CalendarGrid.cells(for: calendarMonth)) { cell in
                        switch cell {
                        case .spacer:
                            Color.clear.frame(height: 28)
                        case let .day(day, dateStr):
                            let calDay = dayMap[dateStr]

                            RoundedRectangle(cornerRadius: 4)
                                .fill(calendarDayColor(calDay))
                                .frame(height: 28)
                                .overlay {
                                    Text("\(day)")
                                        .font(.ledger(.caption2))
                                        .foregroundStyle(calDay != nil ? .white : .primary)
                                }
                                .overlay(alignment: .topTrailing) {
                                    if differentiateWithoutColor, let calDay, calDay.metGoal {
                                        Image(systemName: "checkmark.circle.fill")
                                            .font(.system(size: 7))
                                            .foregroundStyle(.white)
                                            .accessibilityHidden(true)
                                    }
                                }
                                .accessibilityElement(children: .ignore)
                                .accessibilityLabel(heatmapDayLabel(day: day, calendarDay: calDay))
                        }
                    }
                }

                // Legend
                HStack(spacing: 16) {
                    legendItem(color: .green, label: L10n.onTarget, symbol: "checkmark.circle.fill")
                    legendItem(color: accessibleColor(.calories), label: L10n.hasEntries, symbol: "circle.fill")
                    legendItem(color: Color(.systemGray5), label: L10n.noData, symbol: nil)
                }
                .font(.ledger(.caption2))
            }
        }
    }

    private func heatmapDayLabel(day: Int, calendarDay: CalendarDay?) -> String {
        var parts = [String(day)]
        if let calendarDay, calendarDay.calories > 0 {
            parts.append(L10n.caloriesAmount(Int(calendarDay.calories)))
            if calendarDay.metGoal { parts.append(L10n.intentDayGoalMet) }
        } else {
            parts.append(L10n.noEntries)
        }
        return parts.joined(separator: ", ")
    }

    private func calendarDayColor(_ day: CalendarDay?) -> Color {
        guard let day else { return Color(.systemGray5) }
        if day.metGoal { return .green }
        if day.calories > 0 { return accessibleColor(.calories) }
        return Color(.systemGray5)
    }

    private func legendItem(color: Color, label: String, symbol: String?) -> some View {
        HStack(spacing: 4) {
            RoundedRectangle(cornerRadius: 2)
                .fill(color)
                .frame(width: 10, height: 10)
                .overlay {
                    if differentiateWithoutColor, let symbol {
                        Image(systemName: symbol)
                            .font(.system(size: 6))
                            .foregroundStyle(.white)
                    }
                }
                .accessibilityHidden(true)
            Text(label)
                .foregroundStyle(.secondary)
        }
    }

    // MARK: - Weekly vs Monthly Comparison

    @ViewBuilder
    private var comparisonCard: some View {
        if let weekly = weeklyStats, let monthly = monthlyStats {
            CardView {
                VStack(alignment: .leading, spacing: 8) {
                    Label(L10n.avgComparison, systemImage: "arrow.left.arrow.right")
                        .font(.ledger(.headline))

                    HStack(spacing: 8) {
                        Text("")
                            .frame(width: 88, alignment: .leading)
                        Text(L10n.weekly)
                            .font(.ledger(.caption2))
                            .fontWeight(.semibold)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                            .frame(maxWidth: .infinity, alignment: .trailing)
                        Text(L10n.monthly)
                            .font(.ledger(.caption2))
                            .fontWeight(.semibold)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                            .frame(maxWidth: .infinity, alignment: .trailing)
                        Text("")
                            .frame(width: 54)
                    }

                    Divider()

                    comparisonRow(
                        L10n.calories,
                        weekly: weekly.calories,
                        monthly: monthly.calories,
                        unit: "kcal",
                        color: accessibleColor(.calories)
                    )
                    comparisonRow(
                        L10n.protein,
                        weekly: weekly.protein,
                        monthly: monthly.protein,
                        unit: "g",
                        color: accessibleColor(.protein)
                    )
                    comparisonRow(
                        L10n.carbs,
                        weekly: weekly.carbs,
                        monthly: monthly.carbs,
                        unit: "g",
                        color: accessibleColor(.carbs)
                    )
                    comparisonRow(
                        L10n.fat,
                        weekly: weekly.fat,
                        monthly: monthly.fat,
                        unit: "g",
                        color: accessibleColor(.fat)
                    )
                    comparisonRow(
                        L10n.fiber,
                        weekly: weekly.fiber,
                        monthly: monthly.fiber,
                        unit: "g",
                        color: accessibleColor(.fiber)
                    )
                }
            }
        }
    }

    private func comparisonRow(
        _ label: String,
        weekly: Double,
        monthly: Double,
        unit: String,
        color: Color
    ) -> some View {
        let diff = weekly - monthly
        let diffPct = monthly > 0 ? (diff / monthly * 100) : 0
        let arrow = diff > 0 ? "\u{2191}" : (diff < 0 ? "\u{2193}" : "\u{2192}")
        let trendColor: Color = diff > 0 ? accessibleColor(.fiber) : (diff < 0 ? accessibleColor(.protein) : .secondary)

        return HStack(spacing: 8) {
            HStack(spacing: 6) {
                Circle()
                    .fill(color)
                    .frame(width: 7, height: 7)
                    .accessibilityHidden(true)
                Text(label)
                    .font(.ledger(.subheadline))
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            // Fixed label column so the two value columns get equal, generous
            // room and never crowd into a wrap or a hyphenated truncation.
            .frame(width: 88, alignment: .leading)
            Text("\(Int(weekly)) \(unit)")
                .font(.ledger(.subheadline))
                .monospacedDigit()
                .lineLimit(1)
                .frame(maxWidth: .infinity, alignment: .trailing)
            Text("\(Int(monthly)) \(unit)")
                .font(.ledger(.subheadline))
                .monospacedDigit()
                .foregroundStyle(.secondary)
                .lineLimit(1)
                .frame(maxWidth: .infinity, alignment: .trailing)
            Text("\(arrow)\(Int(abs(diffPct)))%")
                .font(.ledger(.caption))
                .fontWeight(.semibold)
                .monospacedDigit()
                .foregroundStyle(trendColor)
                .lineLimit(1)
                .frame(width: 54, alignment: .trailing)
        }
        .accessibilityElement(children: .combine)
    }

    // MARK: - Top Foods

    @ViewBuilder
    private var topFoodsCard: some View {
        if !topFoods.isEmpty {
            CardView {
                VStack(alignment: .leading, spacing: 8) {
                    Label(L10n.topFoods + " (\(selectedRange)d)", systemImage: "trophy")
                        .font(.ledger(.headline))

                    ForEach(Array(topFoods.enumerated()), id: \.element.id) { index, food in
                        HStack {
                            Text("\(index + 1).")
                                .font(.ledger(.caption))
                                .foregroundStyle(.secondary)
                                .frame(width: 20, alignment: .leading)
                            Text(food.foodName)
                                .lineLimit(1)
                            Spacer()
                            Text("\(food.count)x")
                                .font(.ledger(.caption))
                                .foregroundStyle(.secondary)
                            Text("\(Int(food.calories)) cal")
                                .font(.ledger(.caption))
                                .foregroundStyle(accessibleColor(.calories))
                        }
                        .padding(.vertical, 2)
                        .accessibilityElement(children: .combine)
                    }
                }
            }
        }
    }

    // MARK: - Helpers

    /// Contrast-safe variant of a macro's brand color, for text/lines/bars
    /// where the base hues in `MacroColors` fall short of WCAG AA.
    private func accessibleColor(_ macro: AccessibleMacroColor.Macro) -> Color {
        AccessibleMacroColor.color(macro, colorScheme: colorScheme, contrast: colorSchemeContrast)
    }

    private func mealColor(_ mealType: String) -> Color {
        switch mealType.lowercased() {
        case "breakfast": .orange
        case "lunch": .blue
        case "dinner": .purple
        case "snacks", "snack": .green
        default: .gray
        }
    }

    // MARK: - Data Loading

    /// Every request here is optional: a failed or cancelled one (pull to
    /// refresh, then switching tabs cancels the refreshable task) must keep the
    /// value already on screen rather than replace it with nil, which is what
    /// made the streaks card vanish on refresh. The full-screen spinner is only
    /// for the first load; a refresh keeps the cards in place.
    private func loadAll() async {
        isLoading = streaks == nil && weeklyStats == nil && dailyStats.isEmpty
        defer { isLoading = false }

        async let w = try? api.getWeeklyStats()
        async let m = try? api.getMonthlyStats()
        async let s = try? api.getStreaks()
        async let g = try? api.getGoals()

        if let w = await w { weeklyStats = w }
        if let m = await m { monthlyStats = m }
        if let s = await s { streaks = s }
        if let g = await g { goals = g }

        // `topFoods` is not fetched here: `loadChartData` below requests the
        // same endpoint with the same argument and assigns the same property,
        // so doing it twice sent a ninth request per load for nothing.
        await loadChartData()
        await loadCalendar()
    }

    private func loadChartData() async {
        let endDate = Date()
        let startDate = endDate.adding(days: -selectedRange)

        async let daily = try? api.getDailyStats(
            startDate: DateFormatting.isoString(from: startDate),
            endDate: DateFormatting.isoString(from: endDate)
        )
        async let meals = try? api.getMealBreakdown(days: selectedRange)
        async let foods = try? api.getTopFoods(days: selectedRange)

        if let response = await daily {
            dailyStats = response.data
        }
        if let meals = await meals { mealBreakdown = meals }
        if let foods = await foods { topFoods = foods }
    }

    private func loadCalendar() async {
        let components = Calendar.current.dateComponents([.month, .year], from: calendarMonth)
        guard let wire = try? await api.getCalendarStats(
            month: components.month ?? 1,
            year: components.year ?? Calendar.current.component(.year, from: Date())
        ) else { return }
        calendarDays = CalendarDay.days(from: wire, calorieGoal: goals?.calorieGoal)
    }
}
