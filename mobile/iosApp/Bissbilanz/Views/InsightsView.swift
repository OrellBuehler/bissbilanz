import shared
import SwiftUI

struct InsightsView: View {
    /// The four tabs, mirroring Android's grouping so a card lives in the same
    /// place on both platforms.
    private enum Tab: String, Hashable {
        case overview, nutrition, weight, sleep
    }

    /// A store screenshot run's request: "nutrition", or "nutrition:tef:30"
    /// to also open on a section (see `insightScrollAnchor`) and a range.
    private static var screenshotRequest: [String] {
        #if DEBUG
        if StoreScreenshotSeed.isRequested,
           let raw = UserDefaults.standard.string(forKey: StoreScreenshotSeed.insightsTabKey)
        {
            return raw.split(separator: ":", omittingEmptySubsequences: false).map(String.init)
        }
        #endif
        return []
    }

    /// Overview, except in a store screenshot run that asks for another tab.
    private static var initialTab: Tab {
        screenshotRequest.first.flatMap { Tab(rawValue: $0) } ?? .overview
    }

    /// 30 days, as on the web and Android, unless a screenshot run asks for another.
    private static var initialRange: Int {
        let request = screenshotRequest
        let fallback = Int(GeneratedAnalyticsConstantsKt.INSIGHTS_DEFAULT_RANGE_DAYS)
        return request.count > 2 ? Int(request[2]) ?? fallback : fallback
    }

    private static var screenshotAnchor: String? {
        let request = screenshotRequest
        return request.count > 1 && !request[1].isEmpty ? request[1] : nil
    }

    @Environment(BissbilanzAPI.self) private var api
    @Environment(\.modelContext) private var modelContext
    @Environment(EntryRepository.self) private var entryRepository
    @Environment(FoodRepository.self) private var foodRepository
    @Environment(AppModeManager.self) private var appModeManager
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @Environment(RecapStore.self) private var recaps: RecapStore?
    /// Pushed (from Settings) rather than a tab root: the native bar stays
    /// then, with its back button and title.
    @Environment(\.isPresented) private var isPresented

    @State private var weeklyStats: MacroTotals?
    @State private var monthlyStats: MacroTotals?
    @State private var streaks: StreaksResponse?
    @State private var topFoods: [TopFoodEntry] = []
    @State private var dailyStats: [DailyStatsEntry] = []
    @State private var mealBreakdown: [MealBreakdownEntry] = []
    @State private var calendarDays: [CalendarDay] = []
    @State private var goals: Goals?
    @State private var selectedRange = InsightsView.initialRange
    @State private var isLoading = true
    @State private var calendarMonth = AppClock.now
    @State private var selectedTab: Tab = InsightsView.initialTab
    @State private var analytics = InsightsAnalyticsModel()
    @State private var macroSources: MacroKind?
    @State private var openRecap: RecapYear?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        NavigationStack {
            // One scroll view: the header scrolls away, the section tabs stay
            // pinned at the top while the cards scroll under them.
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 0, pinnedViews: [.sectionHeaders]) {
                        InsightsHeader(range: $selectedRange, showsTitle: !isPresented)
                            .padding(.horizontal, Ledger.Metric.screenPadding)
                            .padding(.top, 8)
                            .padding(.bottom, 14)
                        Section {
                            tabContent
                                .padding(.horizontal, Ledger.Metric.screenPadding)
                                .padding(.top, 22)
                                .padding(.bottom, Ledger.Metric.screenPadding)
                        } header: {
                            LedgerUnderlineTabs(
                                selection: $selectedTab.animation(reduceMotion ? nil : .default),
                                tabs: [Tab.overview, .nutrition, .weight, .sleep]
                            ) { tab in
                                Self.title(for: tab)
                            }
                            .padding(.horizontal, Ledger.Metric.screenPadding)
                            .background(Ledger.ground)
                        }
                    }
                }
                .ledgerScreenBackground()
                .ledgerStatusBarBackground()
                .refreshable { await refresh() }
                .navigationTitle(L10n.insights)
                .ledgerNavigationBar(isRoot: !isPresented)
                .task { await loadAll() }
                .onChange(of: selectedRange) { _, _ in
                    Task { await loadChartData() }
                }
                .sheet(item: $macroSources) { macro in
                    MacroSourcesSheet(days: selectedRange, dailyStats: dailyStats, macro: macro)
                        .ledgerSheet()
                }
                .onChange(of: analytics.bundle != nil) { _, loaded in
                    if loaded, let anchor = Self.screenshotAnchor {
                        proxy.scrollTo(anchor, anchor: .top)
                    }
                }
            }
        }
    }

    private static func title(for tab: Tab) -> String {
        switch tab {
        case .overview: L10n.insightsTabOverview
        case .nutrition: L10n.insightsTabNutrition
        case .weight: L10n.weightWidgetTitle
        case .sleep: L10n.sleepSectionTitle
        }
    }

    @ViewBuilder
    private var tabContent: some View {
        switch selectedTab {
        case .overview:
            VStack(alignment: .leading, spacing: 30) {
                if let recaps, !recaps.years.isEmpty {
                    RecapSection(years: recaps.years) { openRecap = $0 }
                }
                overviewContent
            }
            .recapCover($openRecap)
        case .nutrition:
            analyticsTab {
                NutritionInsightsTab(bundle: $0, rangeDays: analytics.range.days, references: analytics.references)
            }
        case .weight:
            analyticsTab {
                WeightInsightsTab(bundle: $0, rangeDays: analytics.range.days, references: analytics.references)
            }
        case .sleep: analyticsTab { SleepInsightsTab(bundle: $0, rangeDays: analytics.range.days) }
        }
    }

    private func refresh() async {
        if selectedTab == .overview {
            await loadAll()
        } else {
            analytics.usePreferences(preferencesRepository.preferences())
            await analytics.refresh(context: modelContext, entries: entryRepository, foods: foodRepository)
        }
    }

    /// The analytics tabs all share one bundle; whichever is opened first pays
    /// for the computation and the rest read the memoised result.
    private func analyticsTab<Content: View>(
        @ViewBuilder content: @escaping (InsightsBundle) -> Content
    ) -> some View {
        VStack(alignment: .leading, spacing: 30) {
            if let bundle = analytics.bundle {
                content(bundle)
            } else if analytics.isLoading {
                LoadingView()
            } else {
                InsightEmptyState()
            }
        }
        .task(id: selectedRange) {
            analytics.range = InsightsAnalyticsModel.Window(rawValue: selectedRange) ?? .month
            analytics.usePreferences(preferencesRepository.preferences())
            await analytics.load(context: modelContext, entries: entryRepository, foods: foodRepository)
        }
    }

    /// One page of range-dependent sections. This used to be a 3-page paging
    /// TabView rendering the same heavy charts three times, which dropped
    /// frames on every swipe; the range control already switches the range,
    /// so one page is enough and scrolls smoothly.
    private var overviewContent: some View {
        InsightsOverview(
            isLoading: isLoading,
            isLocal: appModeManager.isLocal,
            range: selectedRange,
            streaks: streaks,
            dailyStats: dailyStats,
            goals: goals,
            preferences: preferencesRepository.preferences() ?? .defaults,
            mealBreakdown: mealBreakdown,
            calendarMonth: calendarMonth,
            calendarDays: calendarDays,
            weekly: weeklyStats,
            monthly: monthlyStats,
            topFoods: topFoods,
            onMonthStep: { step in
                calendarMonth = calendarMonth.adding(months: step)
                Task { await loadCalendar() }
            },
            onMacroSources: { macroSources = $0 }
        )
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
        async let recapYears: Void = refreshRecaps()

        if let w = await w { weeklyStats = w }
        if let m = await m { monthlyStats = m }
        if let s = await s { streaks = s }
        if let g = await g { goals = g }
        await recapYears

        // `topFoods` is not fetched here: `loadChartData` below requests the
        // same endpoint with the same argument and assigns the same property,
        // so doing it twice sent a ninth request per load for nothing.
        await loadChartData()
        await loadCalendar()
    }

    private func refreshRecaps() async {
        await recaps?.refresh()
    }

    private func loadChartData() async {
        let endDate = AppClock.now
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
            year: components.year ?? Calendar.current.component(.year, from: AppClock.now)
        ) else { return }
        calendarDays = CalendarDay.days(
            from: wire,
            calorieGoal: goals?.calorieGoal,
            preferences: preferencesRepository.preferences() ?? .defaults
        )
    }
}
