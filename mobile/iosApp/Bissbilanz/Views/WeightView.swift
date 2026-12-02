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

/// Direction of the recent weight development shown under the headline.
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
    /// Pushed (dashboard, Settings) or in a sheet rather than a tab root: the
    /// native bar stays then, with its back button.
    @Environment(\.isPresented) private var isPresented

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
    @State private var showsHistory = false
    private let healthImportTip = HealthImportWeightTip()
    /// X-position the user is touching on the chart, used to surface the nearest
    /// data point (Apple Health-style scrubbing).
    @State private var selectedDate: Date?

    /// Rebuilt by `onChange(of: chartInputs)`, so a body evaluation (every
    /// frame while scrubbing the chart) only reads it.
    @State private var chart = WeightChartData()
    /// Rebuilt by `onChange(of: entries)`: the 7-day delta parses every entry.
    @State private var trend: WeightTrend = .steady(nil)

    private static let historyPreviewCount = 5

    private var chartInputs: WeightChartData.Inputs {
        WeightChartData.Inputs(
            entries: entries,
            cutoffDay: selectedRange > 0 ? DateFormatting.isoDay(daysBefore: selectedRange) : nil,
            showProjection: showProjection,
            projectionDays: projectionDays
        )
    }

    /// Off (0) or the projected days, one control for the chart's projection.
    private var projectionSelection: Binding<Int> {
        Binding(
            get: { showProjection ? projectionDays : 0 },
            set: { days in
                if days > 0 {
                    projectionDays = days
                    showProjection = true
                } else {
                    showProjection = false
                }
            }
        )
    }

    var body: some View {
        NavigationStack {
            List {
                if !isPresented {
                    LedgerScreenHeader(title: L10n.weight) {
                        LedgerIconButton(systemImage: "plus", accessibilityLabel: L10n.logWeight, tint: Ledger.accent) {
                            showAddSheet = true
                        }
                    }
                    .ledgerBlockRow(top: 8)
                }
                if isLoading {
                    ProgressView()
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 48)
                        .ledgerBlockRow()
                } else if entries.isEmpty {
                    LedgerEmptyState(title: L10n.weight, message: L10n.noEntriesYet) {
                        Button(L10n.logWeight) { showAddSheet = true }
                            .buttonStyle(.ledgerPrimary)
                    }
                    .ledgerBlockRow()
                } else {
                    TipView(healthImportTip) { action in
                        guard action.id == "learn_more" else { return }
                        showTipHelp = true
                    }
                    .ledgerTip()
                    .ledgerBlockRow(top: 8)
                    if let latest = entries.first {
                        WeightHeadline(latest: latest, trend: trend)
                            .ledgerBlockRow(top: isPresented ? 12 : 18)
                    }
                    if let stats = weightStats,
                       stats.projected14d != nil || stats.projected30d != nil || stats.projected60d != nil
                    {
                        WeightProjectionColumns(stats: stats)
                            .ledgerBlockRow(top: 26)
                    }
                    if let target = goals.targetWeightKg {
                        WeightTargetSection(
                            targetKg: target,
                            targetDate: goals.targetDate,
                            latestKg: entries.first?.weightKg
                        )
                        .ledgerBlockRow(top: 26)
                    }
                    if entries.count >= 2 {
                        WeightChartSection(
                            chart: chart,
                            showProjection: showProjection,
                            selectedRange: $selectedRange,
                            projection: projectionSelection,
                            selectedDate: $selectedDate
                        )
                        .ledgerBlockRow(top: 26)
                    }
                    LedgerSectionHeader(L10n.history) {
                        LedgerSectionTotal("\(entries.count)")
                    }
                    .ledgerBlockRow(top: 26)
                    ForEach(entries.prefix(Self.historyPreviewCount)) { entry in
                        WeightEntryRow(entry: entry) {
                            editingEntry = entry
                        } onDelete: {
                            Task { await deleteEntry(entry) }
                        }
                        .ledgerListRow()
                        .ledgerGroupEnd(
                            entries.count <= Self.historyPreviewCount
                                && entry.id == entries.prefix(Self.historyPreviewCount).last?.id
                        )
                    }
                    if entries.count > Self.historyPreviewCount {
                        LedgerShowAllRow(count: entries.count) { showsHistory = true }
                            .ledgerListRow()
                            .ledgerGroupEnd()
                    }
                }
                Color.clear
                    .ledgerBlockRow(top: 0, bottom: Ledger.Metric.screenPadding)
            }
            .ledgerList()
            .environment(\.defaultMinListRowHeight, 0)
            .ledgerStatusBarBackground()
            .navigationTitle(L10n.weight)
            .ledgerNavigationBar(isRoot: !isPresented)
            .ledgerToolbarActions {
                if isPresented {
                    LedgerIconButton(systemImage: "plus", accessibilityLabel: L10n.logWeight, tint: Ledger.accent) {
                        showAddSheet = true
                    }
                }
            }
            .navigationDestination(isPresented: $showsHistory) {
                WeightHistoryView()
            }
            .sheet(isPresented: $showAddSheet) {
                AddWeightSheet {
                    Task { await loadEntries() }
                }
                .ledgerSheet()
            }
            .sheet(item: $editingEntry) { entry in
                AddWeightSheet(existingEntry: entry) {
                    Task { await loadEntries() }
                }
                .ledgerSheet()
            }
            .sheet(isPresented: $showTipHelp) {
                SafariView(url: HelpLink.url(for: .mobileExtras))
                    .ledgerSheet()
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
                #if DEBUG
                if StoreScreenshotSeed.presents("weight-add") { showAddSheet = true }
                #endif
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

    // MARK: - Data Loading

    /// showSpinner only on first load: flipping isLoading during pull-to-refresh
    /// swaps the rows out for the spinner, which kills the refresh gesture and
    /// leaves it stuck.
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

// MARK: - Headline

/// The latest weight as the display figure under its day, then the trend
/// direction and the change over the last week.
private struct WeightHeadline: View {
    let latest: WeightEntry
    let trend: WeightTrend

    private var deltaText: String {
        trend.delta.map { L10n.deltaPerWeek(L10n.weightKgValue($0.ledgerSigned(decimals: 1))) } ?? "\u{2014}"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(LedgerDateFormat.relativeDay(isoDay: latest.entryDate))
                .ledgerType(.eyebrow)
                .foregroundStyle(Ledger.secondary)
            LedgerHeroNumber(
                value: MacroFormat.fixed(latest.weightKg, digits: 1),
                unit: L10n.ledgerKgUnit,
                valueColor: Ledger.ink,
                type: .display
            )
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                // The direction is carried by the arrow glyph and the word,
                // not by colour.
                Image(systemName: trend.icon)
                    .font(.ledger(.footnote, weight: .semibold))
                    .foregroundStyle(Ledger.ink)
                    .accessibilityHidden(true)
                Text(trend.label)
                    .ledgerType(.labelMedium)
                    .foregroundStyle(Ledger.ink)
                Text(deltaText)
                    .ledgerType(.metaLarge)
                    .foregroundStyle(Ledger.secondary)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(L10n.trendWeight)
            .accessibilityValue("\(trend.label), \(deltaText)")
        }
    }
}

/// The weights the regression over the last 90 days projects, as columns.
private struct WeightProjectionColumns: View {
    let stats: WeightStats

    private var columns: [LedgerMacroColumn] {
        var columns: [LedgerMacroColumn] = []
        let items: [(String, String, Double?)] = [
            ("p14", L10n.projection14d, stats.projected14d),
            ("p30", L10n.projection30d, stats.projected30d),
            ("p60", L10n.projection60d, stats.projected60d),
        ]
        for (id, label, value) in items {
            guard let value else { continue }
            columns.append(
                LedgerMacroColumn(
                    id: id,
                    label: label,
                    value: MacroFormat.fixed(value, digits: 1),
                    suffix: " " + L10n.ledgerKgUnit,
                    accessibilityValue: MacroFormat.kg(value)
                )
            )
        }
        return columns
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            LedgerSectionHeader(L10n.projected) {
                LedgerSectionStatus(text: L10n.ledgerWeightProjectionBasis(WeightStats.windowDays))
            }
            LedgerMacroColumns(columns: columns)
        }
    }
}

/// The goal editor's optional weight target and how far the latest weight
/// sits from it (or that it is reached). No forecast math — that's the chart's projection.
private struct WeightTargetSection: View {
    let targetKg: Double
    let targetDate: String?
    let latestKg: Double?

    private var targetDateText: String? {
        targetDate.map { LedgerDateFormat.day(isoDay: $0) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(L10n.weightTarget)
            LedgerRow(
                label: L10n.ledgerBodyTarget,
                value: MacroFormat.kg(targetKg),
                valueColor: Ledger.ink,
                valueType: .rowValueLarge,
                showsDivider: targetDateText != nil || latestKg != nil
            )
            if let targetDateText {
                LedgerRow(
                    label: L10n.ledgerBodyTargetDate,
                    value: targetDateText,
                    valueType: .rowValueLarge,
                    showsDivider: latestKg != nil
                )
            }
            if let latestKg {
                let remaining = abs(latestKg - targetKg)
                if remaining < 0.05 {
                    LedgerRow(
                        label: L10n.weightTargetReached,
                        value: "",
                        labelColor: Ledger.positive,
                        showsDivider: false
                    )
                } else {
                    LedgerRow(
                        label: L10n.weightTargetRemaining,
                        value: MacroFormat.kg(remaining),
                        valueType: .rowValueLarge,
                        showsDivider: false
                    )
                }
            }
        }
    }
}

// MARK: - Chart

/// The range, the chart in ink (weigh-ins as secondary dots on a thin line,
/// the 7-day average as the ink line, the projection dashed), its legend and
/// the projection control.
private struct WeightChartSection: View {
    let chart: WeightChartData
    let showProjection: Bool
    @Binding var selectedRange: Int
    @Binding var projection: Int
    @Binding var selectedDate: Date?

    private static let ranges = [7, 30, 90, 0]
    private static let projections = [0, 14, 30, 60]

    private static func rangeLabel(_ days: Int) -> String {
        days > 0 ? L10n.ledgerRangeShort(days) : L10n.all
    }

    private static func projectionLabel(_ days: Int) -> String {
        days > 0 ? L10n.ledgerRangeShort(days) : L10n.ledgerBodyOff
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            LedgerSectionHeader(L10n.trend)
            LedgerSegmentedRange(
                selection: $selectedRange,
                options: Self.ranges,
                label: { Self.rangeLabel($0) },
                accessibilityLabel: L10n.range
            )
            if chart.entries.count >= 2 {
                WeightChart(chart: chart, showProjection: showProjection, selectedDate: $selectedDate)
                    .frame(height: 220)
                HStack(spacing: 16) {
                    LedgerLegendKey(mark: .dot, label: L10n.weight, tint: Ledger.secondary)
                    LedgerLegendKey(mark: .line, label: L10n.movingAverage7d)
                    if showProjection {
                        LedgerLegendKey(mark: .dashed, label: L10n.projected)
                    }
                }
            } else {
                Text(L10n.insightsNotEnoughData)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.secondary)
                    .padding(.vertical, 12)
            }
            if chart.entries.count >= 3 {
                HStack(spacing: 12) {
                    Text(L10n.projected)
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.ink)
                        .lineLimit(1)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    LedgerSegmentedRange(
                        selection: $projection,
                        options: Self.projections,
                        label: { Self.projectionLabel($0) },
                        accessibilityLabel: L10n.projected
                    )
                }
                .padding(.top, 4)
            }
        }
    }
}

private struct WeightChart: View {
    let chart: WeightChartData
    let showProjection: Bool
    @Binding var selectedDate: Date?

    /// The charted entry closest to the touched x-position, or nil when the
    /// user isn't scrubbing.
    private var selectedEntry: (date: Date, weightKg: Double)? {
        guard let selectedDate else { return nil }
        return chart.points
            .min { abs($0.date.timeIntervalSince(selectedDate)) < abs($1.date.timeIntervalSince(selectedDate)) }
            .map { (date: $0.date, weightKg: $0.weightKg) }
    }

    /// Read before a VoiceOver user swipes through each weigh-in.
    private var accessibilitySummary: String {
        guard let first = chart.entries.first?.weightKg, let last = chart.entries.last?.weightKg else {
            return L10n.noEntries
        }
        var summary = MacroFormat.kg(last)
        if chart.entries.count > 1 {
            summary += ", " + (last >= first ? L10n.chartTrendingUp : L10n.chartTrendingDown)
        }
        return summary
    }

    var body: some View {
        // Formatted outside the chart builder, which is not main-actor bound.
        let calloutCaption = selectedEntry.map { LedgerDateFormat.day($0.date) } ?? ""
        let dateFormat = LedgerDateFormat.axisDate
        Chart {
            ForEach(chart.points) { point in
                LineMark(
                    x: .value("Date", point.date),
                    y: .value(L10n.weight, point.weightKg),
                    series: .value("Series", "weight")
                )
                .foregroundStyle(Ledger.tertiary)
                .lineStyle(StrokeStyle(lineWidth: 1))

                PointMark(
                    x: .value("Date", point.date),
                    y: .value(L10n.weight, point.weightKg)
                )
                .foregroundStyle(Ledger.secondary)
                .symbolSize(16)
            }

            ForEach(Array(chart.movingAverage.enumerated()), id: \.offset) { _, dataPoint in
                LineMark(
                    x: .value("Date", dataPoint.date),
                    y: .value("Avg", dataPoint.average),
                    series: .value("Series", "moving_avg")
                )
                .foregroundStyle(Ledger.ink)
                .lineStyle(StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
                .interpolationMethod(.monotone)
            }

            if showProjection {
                ForEach(Array(chart.projection.enumerated()), id: \.offset) { _, dataPoint in
                    LineMark(
                        x: .value("Date", dataPoint.date),
                        y: .value("Proj", dataPoint.weight),
                        series: .value("Series", "projection")
                    )
                    .foregroundStyle(Ledger.ink)
                    .lineStyle(StrokeStyle(lineWidth: 1.5, dash: [4, 3]))
                    .interpolationMethod(.linear)
                }
            }

            if let selected = selectedEntry {
                RuleMark(x: .value("Date", selected.date))
                    .foregroundStyle(Ledger.hairline)
                    .annotation(
                        position: .top,
                        spacing: 0,
                        overflowResolution: .init(x: .fit(to: .chart), y: .fit(to: .chart))
                    ) {
                        LedgerChartCallout(
                            caption: calloutCaption,
                            value: MacroFormat.kg(selected.weightKg)
                        )
                    }

                PointMark(
                    x: .value("Date", selected.date),
                    y: .value(L10n.weight, selected.weightKg)
                )
                .foregroundStyle(Ledger.ink)
                .symbolSize(60)
            }
        }
        .chartXSelection(value: $selectedDate)
        .chartYScale(domain: chart.weightRange)
        .chartYAxis {
            AxisMarks(position: .leading, values: .automatic(desiredCount: 4)) { value in
                AxisGridLine().foregroundStyle(Ledger.hairline)
                AxisValueLabel {
                    if let kg = value.as(Double.self) {
                        Text(MacroFormat.fixed(kg, digits: 1))
                            .font(.ledgerMono(.caption2))
                            .foregroundStyle(Ledger.secondary)
                    }
                }
            }
        }
        .chartXAxis {
            AxisMarks(values: .automatic(desiredCount: 4)) { _ in
                AxisValueLabel(format: dateFormat)
                    .font(.ledgerMono(.caption2))
                    .foregroundStyle(Ledger.secondary)
            }
        }
        .accessibilityLabel(L10n.trend)
        .accessibilityValue(accessibilitySummary)
    }
}

/// The value under the finger while scrubbing a chart: date caption over a
/// mono figure, on the ground with a hairline frame, no shadow.
struct LedgerChartCallout: View {
    let caption: String
    let value: String

    var body: some View {
        VStack(spacing: 2) {
            Text(caption)
                .ledgerType(.meta)
                .foregroundStyle(Ledger.secondary)
            Text(value)
                .ledgerType(.metaLargeStrong)
                .foregroundStyle(Ledger.ink)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .background(Ledger.ground, in: RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous)
                .strokeBorder(Ledger.hairline, lineWidth: Ledger.Metric.hairline)
        }
    }
}

/// "Show all" under a preview ledger, with the full count in mono.
struct LedgerShowAllRow: View {
    let count: Int
    let action: () -> Void

    @ScaledMetric(relativeTo: .subheadline) private var minHeight: CGFloat = Ledger.Metric.rowHeight

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                Text(L10n.showAll)
                    .ledgerType(.labelMedium)
                    .foregroundStyle(Ledger.accent)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Text(verbatim: "\(count)")
                    .ledgerType(.rowValue)
                    .foregroundStyle(Ledger.secondary)
                Image(systemName: "chevron.right")
                    .font(.ledger(.caption, weight: .semibold))
                    .foregroundStyle(Ledger.tertiary)
                    .accessibilityHidden(true)
            }
            .frame(minHeight: minHeight)
            .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
        .accessibilityValue("\(count)")
    }
}

// MARK: - Entry Row

/// One history row — shared by the preview ledger on the weight page and the
/// full history subpage: the day in mono with any note under it, the weight
/// right.
struct WeightEntryRow: View {
    let entry: WeightEntry
    let onEdit: () -> Void
    let onDelete: () -> Void

    @ScaledMetric(relativeTo: .subheadline) private var minHeight: CGFloat = Ledger.Metric.rowHeight

    private var dateText: String {
        LedgerDateFormat.day(isoDay: entry.entryDate)
    }

    var body: some View {
        Button(action: onEdit) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(dateText)
                        .ledgerType(.rowValueLarge)
                        .foregroundStyle(Ledger.ink)
                    if let notes = entry.notes, !notes.isEmpty {
                        Text(notes)
                            .ledgerType(.label)
                            .foregroundStyle(Ledger.secondary)
                            .lineLimit(1)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Text(MacroFormat.kg(entry.weightKg))
                    .ledgerType(.rowValueLarge)
                    .foregroundStyle(Ledger.ink)
            }
            .padding(.vertical, 8)
            .frame(minHeight: minHeight)
            // A plain-style button only hit-tests its opaque content, so
            // without this the gap between date and weight ignores taps.
            .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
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
            .tint(Ledger.accent)
        }
        .swipeActions(edge: .leading) {
            Button(action: onEdit) {
                Label(L10n.edit, systemImage: "pencil")
            }
            .tint(Ledger.accent)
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
                .ledgerListRow()
                .ledgerGroupEnd(entry.id == entries.last?.id)
                .onAppear {
                    if entry.id == entries.last?.id {
                        loadNextPage()
                    }
                }
            }
            Color.clear
                .ledgerBlockRow(top: 0, bottom: Ledger.Metric.screenPadding)
        }
        .ledgerList()
        .navigationTitle(L10n.history)
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            if entries.isEmpty { loadNextPage() }
        }
        .sheet(item: $editingEntry) { entry in
            AddWeightSheet(existingEntry: entry) {
                reloadLoadedWindow()
            }
            .ledgerSheet()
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
            List {
                LedgerScreenHeader(
                    eyebrow: L10n.weight,
                    title: existingEntry != nil ? L10n.edit : L10n.logWeight
                ) {
                    Button(L10n.close) { dismiss() }
                        .buttonStyle(.ledgerQuiet)
                }
                .padding(.bottom, 10)
                .ledgerBlockRow(top: 16)
                AddWeightFields(weight: $weight, date: $date, notes: $notes)
            }
            .ledgerList()
            .environment(\.defaultMinListRowHeight, 0)
            .toolbar(.hidden, for: .navigationBar)
            .safeAreaInset(edge: .bottom) {
                LedgerBottomBar {
                    Button(L10n.save) {
                        Task { await save() }
                    }
                    .buttonStyle(.ledgerPrimaryWide)
                    .controlSize(.large)
                    .disabled(weight.isEmpty || isSaving)
                }
            }
            .keyboardDismissable()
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
        .ledgerSheet()
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    private func prefill() {
        guard let entry = existingEntry else { return }
        weight = MacroFormat.editable(entry.weightKg)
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

/// The weight sheet's rows: the weight in an outlined mono field, the day,
/// and an optional note.
private struct AddWeightFields: View {
    @Binding var weight: String
    @Binding var date: Date
    @Binding var notes: String

    var body: some View {
        LedgerFieldRow(L10n.weight, suffix: L10n.ledgerKgUnit, fieldWidth: 132) {
            TextField(MacroFormat.fixed(0, digits: 1), text: $weight)
                .keyboardType(.decimalPad)
        }
        .ledgerListRow()
        LedgerDateRow(L10n.date, selection: $date)
            .ledgerListRow()
        LedgerTextArea(title: L10n.notes, text: $notes)
            .ledgerBlockRow(top: 16)
    }
}
