import Charts
import shared
import SwiftUI
import TipKit

/// Bridges Swift `Double` arrays to/from the boxed-number arrays the shared
/// Kotlin analytics expose across the Objective-C interop boundary.
private extension [Double] {
    var asKotlin: [KotlinDouble] {
        map { KotlinDouble(double: $0) }
    }
}

private extension [KotlinDouble] {
    var asDoubles: [Double] {
        map(\.doubleValue)
    }
}

/// Direction of the recent weight development shown in the trend card.
enum WeightTrend: Equatable {
    case rising(Double)
    case falling(Double)
    case steady(Double?)

    /// Weekly changes inside this band are daily fluctuation noise, not a trend.
    static let steadyBandKg = 0.3

    static func from(delta: Double?) -> WeightTrend {
        guard let delta else { return .steady(nil) }
        // Classification lives in the shared KMP analytics so iOS and Android
        // agree on what counts as a real trend vs. daily-fluctuation noise.
        switch WeightChartAnalyticsKt.classifyWeightTrend(deltaKg: delta, steadyBandKg: steadyBandKg) {
        case .rising: return .rising(delta)
        case .falling: return .falling(delta)
        // SKIE exports the enum as non-frozen, so a `default` keeps the switch
        // exhaustive across Swift toolchains (Xcode 16's 6.1 and CI's 6.2).
        default: return .steady(delta)
        }
    }

    /// Local fallback for the server's `delta_7d` (Local mode / offline):
    /// average of the entries in the 7 days up to the newest entry vs the
    /// 7 days before that. Averaging smooths the day-to-day fluctuation a
    /// point-to-point delta would amplify.
    static func localDelta7d(entries: [WeightEntry]) -> Double? {
        let dated = entries.compactMap { entry -> (date: Date, kg: Double)? in
            guard let date = DateFormatting.date(from: entry.entryDate) else { return nil }
            return (date, entry.weightKg)
        }
        guard let latest = dated.map(\.date).max() else { return nil }
        var recent: [Double] = []
        var previous: [Double] = []
        for sample in dated {
            let days = latest.timeIntervalSince(sample.date) / 86400
            if days < 7 {
                recent.append(sample.kg)
            } else if days < 14 {
                previous.append(sample.kg)
            }
        }
        guard !recent.isEmpty, !previous.isEmpty else { return nil }
        return recent.reduce(0, +) / Double(recent.count) - previous.reduce(0, +) / Double(previous.count)
    }

    var delta: Double? {
        switch self {
        case let .rising(delta), let .falling(delta):
            delta
        case let .steady(delta):
            delta
        }
    }
}

extension WeightTrend {
    var icon: String {
        switch self {
        case .rising: "arrow.up.right"
        case .falling: "arrow.down.right"
        case .steady: "arrow.right"
        }
    }

    var label: String {
        switch self {
        case .rising: L10n.trendRising
        case .falling: L10n.trendFalling
        case .steady: L10n.trendSteady
        }
    }

    var color: Color {
        switch self {
        case .rising: .red
        case .falling: .green
        case .steady: .secondary
        }
    }
}

/// What the weight chart draws, derived once per change of its inputs
/// (`WeightView` rebuilds it in `onChange`) rather than on every read from
/// `body`, and parsing each charted day once. Re-sorting the whole history
/// with two `DateFormatter` parses per comparison, several times per `body`,
/// hung the main thread for seconds (BISSBILANZ-4A).
struct WeightChartData {
    struct Inputs: Equatable {
        var entries: [WeightEntry]
        /// Only entries dated after this day are charted; nil charts the whole history.
        var cutoffDay: String?
        var showProjection: Bool
        var projectionDays: Int
    }

    struct Point: Identifiable {
        let id: String
        let date: Date
        let weightKg: Double
    }

    /// The charted entries, oldest first.
    private(set) var entries: [WeightEntry] = []
    private(set) var points: [Point] = []
    private(set) var movingAverage: [(date: Date, average: Double)] = []
    private(set) var projection: [(date: Date, weight: Double)] = []
    private(set) var weightRange: ClosedRange<Double> = 0 ... 100

    init() {}

    init(_ inputs: Inputs) {
        var days: [String: Date] = [:]
        let charted = DateFormatting.chronological(inputs.entries, after: inputs.cutoffDay, day: \.entryDate)
            .compactMap { entry -> (entry: WeightEntry, date: Date)? in
                guard let date = days[entry.entryDate] ?? DateFormatting.date(from: entry.entryDate) else {
                    return nil
                }
                days[entry.entryDate] = date
                return (entry: entry, date: date)
            }
        entries = charted.map(\.entry)
        points = charted.map { Point(id: $0.entry.id, date: $0.date, weightKg: $0.entry.weightKg) }
        movingAverage = Self.movingAverageLine(of: entries, days: days)
        if inputs.showProjection {
            projection = Self.projectionLine(from: points, days: inputs.projectionDays)
        }
        weightRange = Self.paddedRange(of: entries.map(\.weightKg) + projection.map(\.weight))
    }

    /// 7-calendar-day trailing average (same-date entries collapse to the
    /// latest loggedAt) computed by the shared KMP analytics; the chart only
    /// assembles the dates around it, reusing the days already parsed.
    private static func movingAverageLine(
        of entries: [WeightEntry],
        days: [String: Date]
    ) -> [(date: Date, average: Double)] {
        guard entries.count >= 2 else { return [] }
        let averaged = WeightChartAnalyticsKt.weightMovingAverage(
            entries: entries.map { entry in
                WeightChartInput(date: entry.entryDate, weightKg: entry.weightKg, loggedAt: entry.loggedAt)
            },
            windowDays: 7
        )
        return averaged.compactMap { point in
            guard let date = days[point.date] ?? DateFormatting.date(from: point.date) else { return nil }
            return (date: date, average: point.movingAvg)
        }
    }

    /// Least-squares fit on real day offsets (not entry index) so unevenly
    /// spaced weigh-ins project at the correct rate — matching the web chart.
    /// Starts from the last actual data point's day offset.
    private static func projectionLine(
        from points: [Point],
        days projectionDays: Int
    ) -> [(date: Date, weight: Double)] {
        guard points.count >= 3, let firstDate = points.first?.date, let lastDate = points.last?.date else { return [] }
        let dayOffset = { (date: Date) in date.timeIntervalSince(firstDate) / 86400 }
        let fit = WeightChartAnalyticsKt.linearRegression(
            xs: points.map { dayOffset($0.date) }.asKotlin,
            ys: points.map(\.weightKg).asKotlin
        )
        guard let fit else { return [] }
        let slope = fit.slope
        let intercept = fit.intercept

        var result: [(Date, Double)] = []
        let lastX = dayOffset(lastDate)
        result.append((lastDate, slope * lastX + intercept))
        for day in 1 ... projectionDays {
            let futureDate = lastDate.adding(days: day)
            let futureWeight = slope * (lastX + Double(day)) + intercept
            result.append((futureDate, futureWeight))
        }
        return result
    }

    private static func paddedRange(of weights: [Double]) -> ClosedRange<Double> {
        guard let minW = weights.min(), let maxW = weights.max() else {
            return 0 ... 100
        }
        let padding = max((maxW - minW) * 0.15, 0.5)
        return (minW - padding) ... (maxW + padding)
    }
}

struct WeightView: View {
    @Environment(WeightRepository.self) private var weightRepository
    /// Weight stats are server-computed — they stay on the direct API and
    /// are skipped in Local mode.
    @Environment(BissbilanzAPI.self) private var api
    @Environment(AppModeManager.self) private var appModeManager
    @Environment(GoalsRepository.self) private var goalsRepository

    @State private var entries: [WeightEntry] = []
    @State private var weightStats: WeightStats?
    @State private var goals: Goals = .defaults
    @State private var isLoading = true
    @State private var showAddSheet = false
    @State private var editingEntry: WeightEntry?
    @State private var selectedRange = 30
    @State private var errorMessage: String?
    @State private var showProjection = false
    @State private var projectionDays = 30
    @State private var showTipHelp = false
    private let healthImportTip = HealthImportWeightTip()
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.colorSchemeContrast) private var colorSchemeContrast
    /// X-position the user is touching on the chart, used to surface the nearest
    /// data point (Apple Health-style scrubbing).
    @State private var selectedDate: Date?

    private enum RangeOption: Int, CaseIterable, Identifiable {
        case week = 7
        case month = 30
        case quarter = 90
        case all = 0

        var id: Int {
            rawValue
        }

        var label: String {
            switch self {
            case .week: "7d"
            case .month: "30d"
            case .quarter: "90d"
            case .all: L10n.history
            }
        }
    }

    /// Rebuilt by `onChange(of: chartInputs)`, so a body evaluation (every
    /// frame while scrubbing the chart) only reads it.
    @State private var chart = WeightChartData()
    /// Rebuilt by `onChange(of: entries)`: the 7-day delta parses every entry.
    @State private var trend: WeightTrend = .steady(nil)

    private var chartInputs: WeightChartData.Inputs {
        WeightChartData.Inputs(
            entries: entries,
            cutoffDay: selectedRange > 0 ? DateFormatting.isoDay(daysBefore: selectedRange) : nil,
            showProjection: showProjection,
            projectionDays: projectionDays
        )
    }

    /// The charted entry closest to the touched x-position, or nil when the
    /// user isn't scrubbing.
    private var selectedEntry: (date: Date, weightKg: Double)? {
        guard let selectedDate else { return nil }
        return chart.points
            .min { abs($0.date.timeIntervalSince(selectedDate)) < abs($1.date.timeIntervalSince(selectedDate)) }
            .map { (date: $0.date, weightKg: $0.weightKg) }
    }

    var body: some View {
        NavigationStack {
            Group {
                if isLoading {
                    LoadingView()
                } else if entries.isEmpty {
                    ContentUnavailableView(
                        L10n.weight,
                        systemImage: "scalemass",
                        description: Text(L10n.noEntriesYet)
                    )
                } else {
                    List {
                        TipView(healthImportTip) { action in
                            guard action.id == "learn_more" else { return }
                            showTipHelp = true
                        }
                        statsChipsSection
                        if goals.targetWeightKg != nil { targetSection }
                        if chart.entries.count >= 2 { chartSection }
                        historySection
                    }
                    .brandForm()
                    .listStyle(.insetGrouped)
                }
            }
            .navigationTitle(L10n.weight)
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button {
                        showAddSheet = true
                    } label: {
                        Image(systemName: "plus")
                    }
                    .accessibilityLabel(L10n.logWeight)
                }
            }
            .sheet(isPresented: $showAddSheet) {
                AddWeightSheet {
                    Task { await loadEntries() }
                }
            }
            .sheet(item: $editingEntry) { entry in
                AddWeightSheet(existingEntry: entry) {
                    Task { await loadEntries() }
                }
            }
            .sheet(isPresented: $showTipHelp) {
                SafariView(url: HelpLink.url(for: .mobileExtras))
            }
            .refreshable { await loadEntries() }
            .task {
                await loadEntries(showSpinner: true)
                goals = goalsRepository.goals() ?? .defaults
                async let g: Void? = try? goalsRepository.refresh()
                _ = await g
                goals = goalsRepository.goals() ?? .defaults
            }
            // Cheap local re-read when popping back from the history subpage,
            // where entries can be edited or deleted.
            .onAppear {
                entries = weightRepository.entries()
                HealthImportWeightTip.isImportDisabled = !UserDefaults.standard.bool(
                    forKey: HealthKitService.syncEnabledKey
                )
            }
            .onChange(of: chartInputs, initial: true) { _, inputs in
                chart = WeightChartData(inputs)
            }
            .onChange(of: entries, initial: true) { _, newEntries in
                trend = WeightTrend.from(delta: WeightTrend.localDelta7d(entries: newEntries))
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
    }

    // MARK: - Summary Cards

    /// Top row: latest weight and trend direction side by side as floating
    /// cards (no list container). Server projections follow as equal-width
    /// chips. Row separators are hidden so the cards float with a plain gap
    /// between the rows instead of a divider line.
    private var statsChipsSection: some View {
        Section {
            HStack(spacing: 12) {
                latestCard
                trendCard
            }
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets())
            .listRowSeparator(.hidden)

            if let stats = weightStats,
               stats.projected14d != nil || stats.projected30d != nil || stats.projected60d != nil
            {
                HStack(spacing: 12) {
                    if let p14 = stats.projected14d {
                        statChip(L10n.projection14d, value: MacroFormat.kg(p14), color: .purple)
                    }
                    if let p30 = stats.projected30d {
                        statChip(L10n.projection30d, value: MacroFormat.kg(p30), color: .purple)
                    }
                    if let p60 = stats.projected60d {
                        statChip(L10n.projection60d, value: MacroFormat.kg(p60), color: .purple)
                    }
                }
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 12, leading: 0, bottom: 0, trailing: 0))
                .listRowSeparator(.hidden)
            }
        }
    }

    /// A single row surfacing the goal-editor's optional weight target (see
    /// `SettingsView`'s goals sheet) and how far the latest entry sits from
    /// it. No forecast math — that's `WeightChartData.projection`'s job for the chart.
    private var targetSection: some View {
        Section {
            HStack {
                Image(systemName: "target")
                    .foregroundStyle(.blue)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(L10n.weightTargetValue(targetWeightText, date: targetDateText))
                        .font(.ledger(.subheadline))
                    if let targetDeltaText {
                        Text("\(L10n.weightTargetRemaining): \(targetDeltaText)")
                            .font(.ledger(.caption))
                            .foregroundStyle(.secondary)
                    }
                }
                Spacer()
            }
            .accessibilityElement(children: .combine)
        }
    }

    private var targetWeightText: String {
        String(format: "%.1f", goals.targetWeightKg ?? 0)
    }

    private var targetDateText: String? {
        goals.targetDate.flatMap(DateFormatting.date(from:)).map(DateFormatting.displayString(from:))
    }

    /// Signed distance from the latest weight to the target, or nil when
    /// there's no target or no logged weight yet.
    private var targetDeltaText: String? {
        guard let target = goals.targetWeightKg, let latest = entries.first?.weightKg else { return nil }
        return MacroFormat.kg(latest - target, signed: true)
    }

    private var latestCard: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                Image(systemName: "scalemass")
                    .font(.ledger(.caption))
                    .foregroundStyle(.blue)
                    .accessibilityHidden(true)
                Text(L10n.latestWeight)
                    .font(.ledger(.caption))
                    .foregroundStyle(.secondary)
            }
            Text(MacroFormat.kg(entries.first?.weightKg ?? 0))
                .font(.ledger(.title2))
                .fontWeight(.bold)
                .monospacedDigit()
                .contentTransition(.numericText(value: entries.first?.weightKg ?? 0))
                .foregroundStyle(Color.blue.accessibleForeground(colorScheme: colorScheme, contrast: colorSchemeContrast))
                .lineLimit(1)
                .minimumScaleFactor(0.7)
            Text(latestDateText)
                .font(.ledger(.caption2))
                .foregroundStyle(.tertiary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card(padding: Brand.Spacing.compact)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(L10n.latestWeight)
        .accessibilityValue("\(MacroFormat.kg(entries.first?.weightKg ?? 0)), \(latestDateText)")
    }

    private var latestDateText: String {
        guard let latest = entries.first else { return "" }
        if let date = DateFormatting.date(from: latest.entryDate) {
            return DateFormatting.displayString(from: date)
        }
        return latest.entryDate
    }

    private var trendCard: some View {
        let tint = trend.color.accessibleForeground(colorScheme: colorScheme, contrast: colorSchemeContrast)
        return VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                Image(systemName: "chart.line.uptrend.xyaxis")
                    .font(.ledger(.caption))
                    .foregroundStyle(tint)
                    .accessibilityHidden(true)
                Text(L10n.trendWeight)
                    .font(.ledger(.caption))
                    .foregroundStyle(.secondary)
            }
            HStack(spacing: 6) {
                // The direction is also carried by a distinct arrow glyph
                // (up-right/down-right/right) and the text label, not color alone.
                Image(systemName: trend.icon)
                    .accessibilityHidden(true)
                Text(trend.label)
            }
            .font(.ledger(.title2))
            .fontWeight(.bold)
            .foregroundStyle(tint)
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            Text(trend.delta.map { L10n.deltaPerWeek(MacroFormat.kg($0, signed: true)) } ?? "—")
                .font(.ledger(.caption2))
                .foregroundStyle(.tertiary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card(padding: Brand.Spacing.compact)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(L10n.trendWeight)
        .accessibilityValue(
            "\(trend.label), \(trend.delta.map { L10n.deltaPerWeek(MacroFormat.kg($0, signed: true)) } ?? "—")"
        )
    }

    private func statChip(_ label: String, value: String, color: Color) -> some View {
        VStack(spacing: 4) {
            Text(label)
                .font(.ledger(.caption2))
                .foregroundStyle(.secondary)
            Text(value)
                .font(.ledger(.subheadline))
                .fontWeight(.semibold)
                .monospacedDigit()
                .foregroundStyle(color.accessibleForeground(colorScheme: colorScheme, contrast: colorSchemeContrast))
        }
        .frame(maxWidth: .infinity)
        .card(padding: Brand.Spacing.tight)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
        .accessibilityValue(value)
    }

    /// Read before a VoiceOver user swipes through each weigh-in.
    private var weightChartAccessibilitySummary: String {
        guard let first = chart.entries.first?.weightKg, let last = chart.entries.last?.weightKg else {
            return L10n.noEntries
        }
        var summary = MacroFormat.kg(last)
        if chart.entries.count > 1 {
            summary += ", " + (last >= first ? L10n.chartTrendingUp : L10n.chartTrendingDown)
        }
        return summary
    }

    // MARK: - Chart Section

    private var chartSection: some View {
        Section {
            VStack(alignment: .leading, spacing: 12) {
                Text(L10n.trend)
                    .font(.ledger(.headline))

                Picker(L10n.range, selection: $selectedRange) {
                    ForEach(RangeOption.allCases) { option in
                        Text(option.label).tag(option.rawValue)
                    }
                }
                .pickerStyle(.segmented)

                Chart {
                    ForEach(chart.points) { point in
                        LineMark(
                            x: .value("Date", point.date),
                            y: .value(L10n.weight, point.weightKg)
                        )
                        .foregroundStyle(.blue)
                        .interpolationMethod(.catmullRom)

                        PointMark(
                            x: .value("Date", point.date),
                            y: .value(L10n.weight, point.weightKg)
                        )
                        .foregroundStyle(.blue)
                        .symbolSize(30)
                    }

                    ForEach(Array(chart.movingAverage.enumerated()), id: \.offset) { _, dataPoint in
                        LineMark(
                            x: .value("Date", dataPoint.date),
                            y: .value("Avg", dataPoint.average),
                            series: .value("Series", "moving_avg")
                        )
                        .foregroundStyle(.orange.opacity(0.8))
                        .lineStyle(StrokeStyle(lineWidth: 2, dash: [6, 3]))
                        .interpolationMethod(.catmullRom)
                    }

                    if showProjection {
                        ForEach(Array(chart.projection.enumerated()), id: \.offset) { _, dataPoint in
                            LineMark(
                                x: .value("Date", dataPoint.date),
                                y: .value("Proj", dataPoint.weight),
                                series: .value("Series", "projection")
                            )
                            .foregroundStyle(.purple.opacity(0.6))
                            .lineStyle(StrokeStyle(lineWidth: 2, dash: [4, 4]))
                            .interpolationMethod(.linear)
                        }
                    }

                    if let selected = selectedEntry {
                        RuleMark(x: .value("Date", selected.date))
                            .foregroundStyle(.secondary.opacity(0.4))
                            .annotation(
                                position: .top,
                                spacing: 0,
                                overflowResolution: .init(x: .fit(to: .chart), y: .fit(to: .chart))
                            ) {
                                VStack(spacing: 2) {
                                    Text(DateFormatting.displayString(from: selected.date))
                                        .font(.ledger(.caption2))
                                        .foregroundStyle(.secondary)
                                    Text(MacroFormat.kg(selected.weightKg))
                                        .font(.ledger(.caption))
                                        .fontWeight(.semibold)
                                        .foregroundStyle(.blue)
                                }
                                .padding(.horizontal, 8)
                                .padding(.vertical, 4)
                                // Solid background instead of a glass material so
                                // the values stay legible over the chart lines.
                                .background(Color(.systemBackground), in: RoundedRectangle(cornerRadius: 8))
                                .overlay {
                                    RoundedRectangle(cornerRadius: 8)
                                        .stroke(.quaternary, lineWidth: 0.5)
                                }
                                .shadow(color: .black.opacity(0.12), radius: 3, y: 1)
                            }

                        PointMark(
                            x: .value("Date", selected.date),
                            y: .value(L10n.weight, selected.weightKg)
                        )
                        .foregroundStyle(.blue)
                        .symbolSize(80)
                    }
                }
                .chartXSelection(value: $selectedDate)
                .chartYScale(domain: chart.weightRange)
                .chartYAxis {
                    AxisMarks(position: .leading) { value in
                        AxisValueLabel {
                            if let kg = value.as(Double.self) {
                                Text("\(kg, specifier: "%.1f")")
                                    .font(.ledger(.caption2))
                            }
                        }
                        AxisGridLine()
                    }
                }
                .chartXAxis {
                    AxisMarks(values: .automatic(desiredCount: 5)) { _ in
                        AxisValueLabel(format: .dateTime.month(.abbreviated).day())
                        AxisGridLine()
                    }
                }
                .frame(height: 200)
                .accessibilityLabel(L10n.trend)
                .accessibilityValue(weightChartAccessibilitySummary)

                // Projection toggle
                HStack {
                    Toggle(L10n.projected, isOn: $showProjection)
                        .font(.ledger(.caption))

                    if showProjection {
                        Picker("", selection: $projectionDays) {
                            Text(L10n.projection14d).tag(14)
                            Text(L10n.projection30d).tag(30)
                            Text(L10n.projection60d).tag(60)
                        }
                        .pickerStyle(.segmented)
                        .frame(width: 180)
                    }
                }

                // Legend
                HStack(spacing: 16) {
                    HStack(spacing: 4) {
                        Circle().fill(.blue).frame(width: 8, height: 8)
                            .accessibilityHidden(true)
                        Text(L10n.weight).font(.ledger(.caption2)).foregroundStyle(.secondary)
                    }
                    HStack(spacing: 4) {
                        RoundedRectangle(cornerRadius: 1)
                            .fill(.orange)
                            .frame(width: 16, height: 2)
                            .accessibilityHidden(true)
                        Text(L10n.movingAverage7d).font(.ledger(.caption2)).foregroundStyle(.secondary)
                    }
                    if showProjection {
                        HStack(spacing: 4) {
                            RoundedRectangle(cornerRadius: 1)
                                .fill(.purple)
                                .frame(width: 16, height: 2)
                                .accessibilityHidden(true)
                            Text(L10n.projected).font(.ledger(.caption2)).foregroundStyle(.secondary)
                        }
                    }
                }
            }
            .padding(.vertical, 4)
        }
    }

    // MARK: - History Section

    private static let historyPreviewCount = 5

    private var historySection: some View {
        Section(L10n.history) {
            ForEach(entries.prefix(Self.historyPreviewCount)) { entry in
                WeightEntryRow(entry: entry) {
                    editingEntry = entry
                } onDelete: {
                    Task { await deleteEntry(entry) }
                }
            }
            if entries.count > Self.historyPreviewCount {
                NavigationLink {
                    WeightHistoryView()
                } label: {
                    HStack {
                        Text(L10n.showAll)
                        Spacer()
                        Text("\(entries.count)")
                            .foregroundStyle(.secondary)
                    }
                }
            }
        }
    }

    // MARK: - Data Loading

    /// showSpinner only on first load: flipping isLoading during pull-to-refresh
    /// swaps the List out for LoadingView, which kills the refresh gesture and
    /// leaves the spinner stuck.
    private func loadEntries(showSpinner: Bool = false) async {
        entries = weightRepository.entries()
        if showSpinner { isLoading = entries.isEmpty }

        try? await weightRepository.refresh()
        entries = weightRepository.entries()
        weightStats = WeightStats.computed(from: entries)

        isLoading = false

        if await HealthKitImporter.importWeightsIfEnabled(into: weightRepository) {
            entries = weightRepository.entries()
            weightStats = WeightStats.computed(from: entries)
        }
    }

    private func deleteEntry(_ entry: WeightEntry) async {
        do {
            try await weightRepository.deleteEntry(id: entry.id)
            UINotificationFeedbackGenerator().notificationOccurred(.success)
        } catch {
            errorMessage = error.localizedDescription
        }
        entries = weightRepository.entries()
    }
}

// MARK: - Entry Row

/// One history row — shared by the preview list on the weight page and the
/// full history subpage.
struct WeightEntryRow: View {
    let entry: WeightEntry
    let onEdit: () -> Void
    let onDelete: () -> Void

    var body: some View {
        Button(action: onEdit) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    if let date = DateFormatting.date(from: entry.entryDate) {
                        Text(DateFormatting.displayString(from: date))
                            .font(.ledger(.body))
                            .foregroundStyle(.primary)
                    } else {
                        Text(entry.entryDate)
                            .font(.ledger(.body))
                            .foregroundStyle(.primary)
                    }
                    if let notes = entry.notes, !notes.isEmpty {
                        Text(notes)
                            .font(.ledger(.caption))
                            .foregroundStyle(.tertiary)
                            .lineLimit(1)
                    }
                }
                Spacer()
                Text("\(entry.weightKg, specifier: "%.1f") kg")
                    .foregroundStyle(.secondary)
            }
            // A plain-style button only hit-tests its opaque content, so
            // without this the Spacer gap between date and weight ignores taps.
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        // Lets Siri resolve "this entry" against the row on screen (iOS 18.4+;
        // a no-op before).
        .siriEntity(WeightEntity.self, id: entry.id)
        .swipeActions(edge: .trailing, allowsFullSwipe: true) {
            Button(role: .destructive, action: onDelete) {
                Label(L10n.delete, systemImage: "trash")
            }

            Button(action: onEdit) {
                Label(L10n.edit, systemImage: "pencil")
            }
            .tint(Brand.accent)
        }
        .swipeActions(edge: .leading) {
            Button(action: onEdit) {
                Label(L10n.edit, systemImage: "pencil")
            }
            .tint(Brand.accent)
        }
    }
}

// MARK: - Full History

/// All weight entries, loaded page-wise from the local store as the list
/// scrolls — List rows are lazy, so reaching the last loaded row triggers
/// the next page fetch.
struct WeightHistoryView: View {
    @Environment(WeightRepository.self) private var weightRepository

    @State private var entries: [WeightEntry] = []
    @State private var hasMore = true
    @State private var editingEntry: WeightEntry?
    @State private var errorMessage: String?

    private static let pageSize = 50

    var body: some View {
        List {
            ForEach(entries) { entry in
                WeightEntryRow(entry: entry) {
                    editingEntry = entry
                } onDelete: {
                    Task { await deleteEntry(entry) }
                }
                .onAppear {
                    if entry.id == entries.last?.id {
                        loadNextPage()
                    }
                }
            }
        }
        .brandForm()
        .navigationTitle(L10n.history)
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            if entries.isEmpty { loadNextPage() }
        }
        .sheet(item: $editingEntry) { entry in
            AddWeightSheet(existingEntry: entry) {
                reloadLoadedWindow()
            }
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

    private func loadNextPage() {
        guard hasMore else { return }
        let page = weightRepository.entries(offset: entries.count, limit: Self.pageSize)
        entries += page
        hasMore = page.count == Self.pageSize
    }

    /// Re-reads everything loaded so far in one fetch — an edit can change an
    /// entry's date and therefore its position in the ordering.
    private func reloadLoadedWindow() {
        let limit = max(entries.count, Self.pageSize)
        entries = weightRepository.entries(offset: 0, limit: limit)
        hasMore = entries.count == limit
    }

    private func deleteEntry(_ entry: WeightEntry) async {
        do {
            try await weightRepository.deleteEntry(id: entry.id)
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            entries.removeAll { $0.id == entry.id }
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

// MARK: - Add / Edit Weight Sheet

struct AddWeightSheet: View {
    @Environment(WeightRepository.self) private var weightRepository
    @Environment(\.dismiss) private var dismiss

    let existingEntry: WeightEntry?
    let onSaved: () -> Void

    @State private var weight = ""
    @State private var date = Date()
    @State private var notes = ""
    @State private var isSaving = false
    @State private var errorMessage: String?

    init(existingEntry: WeightEntry? = nil, onSaved: @escaping () -> Void) {
        self.existingEntry = existingEntry
        self.onSaved = onSaved
    }

    var body: some View {
        NavigationStack {
            Form {
                Section(L10n.weight) {
                    HStack {
                        TextField(L10n.weight, text: $weight)
                            .keyboardType(.decimalPad)
                        Text("kg")
                            .foregroundStyle(.secondary)
                    }
                }

                Section {
                    DatePicker(L10n.today, selection: $date, displayedComponents: .date)
                }

                Section {
                    TextField(L10n.notes, text: $notes)
                }
            }
            .brandForm()
            .keyboardDismissable()
            .navigationTitle(existingEntry != nil ? L10n.edit : L10n.logWeight)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.cancel) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(L10n.save) {
                        Task { await save() }
                    }
                    .disabled(weight.isEmpty || isSaving)
                    .fontWeight(.semibold)
                }
            }
            .onAppear { prefill() }
            .alert(
                L10n.error,
                isPresented: .init(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })
            ) {
                Button(L10n.ok, role: .cancel) {}
            } message: {
                if let errorMessage { Text(errorMessage) }
            }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    private func prefill() {
        guard let entry = existingEntry else { return }
        weight = "\(entry.weightKg)"
        notes = entry.notes ?? ""
        if let d = DateFormatting.date(from: entry.entryDate) {
            date = d
        }
    }

    private func save() async {
        guard let kg = Double.parseUserInput(weight) else { return }
        isSaving = true
        let dateStr = DateFormatting.isoString(from: date)

        do {
            if let existing = existingEntry {
                // The form always shows the entry's full current state, so notes
                // is sent explicitly (`.some`) rather than omitted — an emptied
                // note must reach the server as a null or the old text survives
                // the edit.
                let update = WeightUpdate(
                    weightKg: kg,
                    entryDate: dateStr,
                    notes: .some(notes.isEmpty ? nil : notes)
                )
                try await weightRepository.updateEntry(id: existing.id, update)
            } else {
                let entry = WeightCreate(
                    weightKg: kg,
                    entryDate: dateStr,
                    notes: notes.isEmpty ? nil : notes
                )
                try await weightRepository.createEntry(entry)
            }
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            onSaved()
            dismiss()
        } catch {
            errorMessage = error.localizedDescription
        }
        isSaving = false
    }
}
