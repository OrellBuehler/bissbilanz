import Charts
import SwiftUI
import TipKit

/// Sleep duration in "7h 30m" form — shared by the cards, rows and chart.
func formatSleepDuration(_ minutes: Int) -> String {
    let hours = minutes / 60
    let remainder = minutes % 60
    return remainder == 0 ? "\(hours)h" : "\(hours)h \(remainder)m"
}

/// Sleep quality on the 1–10 scale. Manual entries are whole numbers; synced
/// sources can carry one decimal (e.g. a 0–100 score mapped to 9.7), so a
/// fractional value shows one decimal and a round value stays integer.
func formatSleepQuality(_ quality: Double) -> String {
    MacroFormat.nutrient(quality)
}

/// Hours with one decimal, the figure style of a sleep duration ("7.5").
func formatSleepHours(_ minutes: Int) -> String {
    MacroFormat.fixed(Double(minutes) / 60, digits: 1)
}

struct SleepView: View {
    @Environment(SleepRepository.self) private var sleepRepository
    /// Pushed (dashboard, Settings) or in a sheet rather than a tab root: the
    /// native bar stays then, with its back button.
    @Environment(\.isPresented) private var isPresented

    @State private var entries: [SleepEntry] = []
    @State private var isLoading = true
    @State private var showAddSheet = false
    @State private var editingEntry: SleepEntry?
    @State private var selectedRange = 30
    @State private var errorMessage: String?
    @State private var showTipHelp = false
    @State private var showsHistory = false
    private let healthImportTip = HealthImportSleepTip()

    private static let historyPreviewCount = 5

    /// Compares the day strings instead of parsing them; see `DateFormatting.chronological`.
    private var chartEntries: [SleepEntry] {
        let cutoffDay = selectedRange > 0 ? DateFormatting.isoDay(daysBefore: selectedRange) : nil
        return DateFormatting.chronological(entries, after: cutoffDay, day: \.entryDate)
    }

    var body: some View {
        NavigationStack {
            List {
                if !isPresented {
                    LedgerScreenHeader(title: L10n.sleep) {
                        LedgerIconButton(systemImage: "plus", accessibilityLabel: L10n.logSleep, tint: Ledger.accent) {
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
                    LedgerEmptyState(title: L10n.sleep, message: L10n.noEntriesYet) {
                        Button(L10n.logSleep) { showAddSheet = true }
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
                        SleepHeadline(latest: latest, entries: entries)
                            .ledgerBlockRow(top: isPresented ? 12 : 18)
                    }
                    LedgerSegmentedRange(
                        selection: $selectedRange,
                        options: [7, 30, 90],
                        label: { L10n.ledgerRangeShort($0) },
                        accessibilityLabel: L10n.range
                    )
                    .ledgerBlockRow(top: 24)
                    SleepCharts(entries: chartEntries)
                        .ledgerBlockRow(top: 22)
                    LedgerSectionHeader(L10n.history) {
                        LedgerSectionTotal("\(entries.count)")
                    }
                    .ledgerBlockRow(top: 26)
                    ForEach(entries.prefix(Self.historyPreviewCount)) { entry in
                        SleepEntryRow(entry: entry) {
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
            .navigationTitle(L10n.sleep)
            .ledgerNavigationBar(isRoot: !isPresented)
            .ledgerToolbarActions {
                if isPresented {
                    LedgerIconButton(systemImage: "plus", accessibilityLabel: L10n.logSleep, tint: Ledger.accent) {
                        showAddSheet = true
                    }
                }
            }
            .navigationDestination(isPresented: $showsHistory) {
                SleepHistoryView()
            }
            .sheet(isPresented: $showAddSheet) {
                AddSleepSheet {
                    Task { await loadEntries() }
                }
                .ledgerSheet()
            }
            .sheet(item: $editingEntry) { entry in
                AddSleepSheet(existingEntry: entry) {
                    Task { await loadEntries() }
                }
                .ledgerSheet()
            }
            .sheet(isPresented: $showTipHelp) {
                SafariView(url: HelpLink.url(for: .mobileExtras))
                    .ledgerSheet()
            }
            .refreshable { await loadEntries() }
            .task { await loadEntries(showSpinner: true) }
            // Cheap local re-read when popping back from the history subpage,
            // where entries can be edited or deleted.
            .onAppear {
                entries = sleepRepository.entries()
                HealthImportSleepTip.isImportDisabled = !UserDefaults.standard.bool(
                    forKey: HealthKitService.readSleepEnabledKey
                )
                #if DEBUG
                if StoreScreenshotSeed.presents("sleep-add") { showAddSheet = true }
                #endif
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
        entries = sleepRepository.entries()
        if showSpinner { isLoading = entries.isEmpty }

        try? await sleepRepository.refresh()
        entries = sleepRepository.entries()

        isLoading = false

        if await HealthKitImporter.importSleepIfEnabled(into: sleepRepository) {
            entries = sleepRepository.entries()
        }
    }

    private func deleteEntry(_ entry: SleepEntry) async {
        do {
            try await sleepRepository.deleteEntry(id: entry.id)
            UINotificationFeedbackGenerator().notificationOccurred(.success)
        } catch {
            errorMessage = error.localizedDescription
        }
        entries = sleepRepository.entries()
    }
}

// MARK: - Headline

/// Last night's duration as the display figure under "Last night · day", its
/// quality, then the 7-day averages as columns.
private struct SleepHeadline: View {
    let latest: SleepEntry
    let entries: [SleepEntry]

    /// Entries from the last 7 calendar days, backing the averages.
    private var recentEntries: [SleepEntry] {
        let cutoffDay = DateFormatting.isoDay(daysBefore: 7)
        return entries.filter { $0.entryDate > cutoffDay }
    }

    private var eyebrow: String {
        "\(L10n.lastNight) \u{00B7} \(LedgerDateFormat.relativeDay(isoDay: latest.entryDate))"
    }

    private var averageColumns: [LedgerMacroColumn] {
        let recent = recentEntries
        guard !recent.isEmpty else { return [] }
        let avgMinutes = recent.map(\.durationMinutes).reduce(0, +) / recent.count
        let avgQuality = recent.map(\.quality).reduce(0, +) / Double(recent.count)
        return [
            LedgerMacroColumn(
                id: "duration",
                label: L10n.sevenDayAverage,
                value: formatSleepHours(avgMinutes),
                suffix: " h",
                accessibilityValue: formatSleepDuration(avgMinutes)
            ),
            LedgerMacroColumn(
                id: "quality",
                label: L10n.ledgerBodyAvgQuality,
                value: MacroFormat.fixed(avgQuality, digits: 1),
                suffix: "/10"
            ),
        ]
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(eyebrow)
                .ledgerType(.eyebrow)
                .foregroundStyle(Ledger.secondary)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
            LedgerHeroNumber(
                value: formatSleepHours(latest.durationMinutes),
                unit: L10n.ledgerBodyHoursUnit,
                valueColor: Ledger.ink,
                type: .display
            )
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(L10n.lastNight)
            .accessibilityValue(formatSleepDuration(latest.durationMinutes))
            Text(L10n.ledgerBodyQualityValue(formatSleepQuality(latest.quality)))
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
            let columns = averageColumns
            if !columns.isEmpty {
                LedgerMacroColumns(columns: columns)
                    .padding(.top, 14)
            }
        }
    }
}

// MARK: - Charts

/// Hours slept per night as ink bars, then the quality per night as an ink
/// line on its 0–10 axis.
private struct SleepCharts: View {
    let entries: [SleepEntry]

    private var chartPoints: [(date: Date, hours: Double, quality: Double)] {
        entries.compactMap { entry in
            guard let date = DateFormatting.date(from: entry.entryDate) else { return nil }
            return (date: date, hours: Double(entry.durationMinutes) / 60, quality: entry.quality)
        }
    }

    /// Read before a VoiceOver user swipes through each night.
    private var durationSummary: String {
        guard !entries.isEmpty else { return L10n.noEntries }
        let avgMinutes = entries.map(\.durationMinutes).reduce(0, +) / entries.count
        return "\(L10n.average): \(formatSleepDuration(avgMinutes))"
    }

    var body: some View {
        let points = chartPoints
        VStack(alignment: .leading, spacing: 12) {
            LedgerSectionHeader(L10n.ledgerBodyDurationTrend)
            if points.count >= 2 {
                SleepDurationChart(points: points.map { (date: $0.date, hours: $0.hours) })
                    .frame(height: 180)
                    .accessibilityLabel(L10n.ledgerBodyDurationTrend)
                    .accessibilityValue(durationSummary)
                LedgerSectionHeader(L10n.ledgerBodyQualityTrend)
                    .padding(.top, 16)
                SleepQualityChart(points: points.map { (date: $0.date, quality: $0.quality) })
                    .frame(height: 140)
                    .accessibilityLabel(L10n.ledgerBodyQualityTrend)
            } else {
                Text(L10n.insightsNotEnoughData)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.secondary)
                    .padding(.vertical, 8)
            }
        }
    }
}

private struct SleepDurationChart: View {
    let points: [(date: Date, hours: Double)]

    var body: some View {
        let dateFormat = LedgerDateFormat.axisDate
        Chart {
            ForEach(Array(points.enumerated()), id: \.offset) { _, point in
                BarMark(
                    x: .value("Date", point.date, unit: .day),
                    y: .value(L10n.sleepDuration, point.hours)
                )
                .foregroundStyle(Ledger.ink)
                .cornerRadius(Ledger.Radius.segment)
            }
        }
        .chartYAxis {
            AxisMarks(position: .leading, values: .automatic(desiredCount: 3)) { value in
                AxisGridLine().foregroundStyle(Ledger.hairline)
                AxisValueLabel {
                    if let hours = value.as(Double.self) {
                        Text(String(format: "%.0f", hours))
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
        // Room for the last date label, which starts at the last bar.
        .chartXScale(range: .plotDimension(endPadding: 36))
    }
}

private struct SleepQualityChart: View {
    let points: [(date: Date, quality: Double)]

    var body: some View {
        let dateFormat = LedgerDateFormat.axisDate
        Chart {
            ForEach(Array(points.enumerated()), id: \.offset) { _, point in
                LineMark(
                    x: .value("Date", point.date, unit: .day),
                    y: .value(L10n.sleepQuality, point.quality)
                )
                .foregroundStyle(Ledger.ink)
                .lineStyle(StrokeStyle(lineWidth: 1.5, lineCap: .round, lineJoin: .round))
                PointMark(
                    x: .value("Date", point.date, unit: .day),
                    y: .value(L10n.sleepQuality, point.quality)
                )
                .foregroundStyle(Ledger.ink)
                .symbolSize(14)
            }
        }
        .chartYScale(domain: 0 ... 10)
        .chartYAxis {
            AxisMarks(position: .leading, values: [0.0, 5.0, 10.0]) { value in
                AxisGridLine().foregroundStyle(Ledger.hairline)
                AxisValueLabel {
                    if let number = value.as(Double.self) {
                        Text(MacroFormat.nutrient(number))
                    }
                }
                    .font(.ledgerMono(.caption2))
                    .foregroundStyle(Ledger.secondary)
            }
        }
        .chartXAxis {
            AxisMarks(values: .automatic(desiredCount: 4)) { _ in
                AxisValueLabel(format: dateFormat)
                    .font(.ledgerMono(.caption2))
                    .foregroundStyle(Ledger.secondary)
            }
        }
        .chartXScale(range: .plotDimension(endPadding: 36))
    }
}

// MARK: - Entry Row

/// One history row — shared by the preview ledger on the sleep page and the
/// full history subpage: the day in mono with any note under it, then the
/// duration and the quality out of 10.
struct SleepEntryRow: View {
    let entry: SleepEntry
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
                VStack(alignment: .trailing, spacing: 2) {
                    Text(formatSleepDuration(entry.durationMinutes))
                        .ledgerType(.rowValueLarge)
                        .foregroundStyle(Ledger.ink)
                    Text(verbatim: "\(formatSleepQuality(entry.quality))/10")
                        .ledgerType(.meta)
                        .foregroundStyle(Ledger.secondary)
                }
            }
            .padding(.vertical, 8)
            .frame(minHeight: minHeight)
            .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
        .accessibilityElement(children: .combine)
        // Lets Siri resolve "this entry" against the row on screen (iOS 18.4+;
        // a no-op before).
        .siriEntity(SleepEntity.self, id: entry.id)
        .swipeActions(edge: .trailing) {
            Button(role: .destructive, action: onDelete) {
                Label(L10n.delete, systemImage: "trash")
            }
        }
    }
}

// MARK: - Full History

/// All sleep entries, loaded page-wise from the local store as the list
/// scrolls — List rows are lazy, so reaching the last loaded row triggers
/// the next page fetch.
struct SleepHistoryView: View {
    @Environment(SleepRepository.self) private var sleepRepository

    @State private var entries: [SleepEntry] = []
    @State private var hasMore = true
    @State private var editingEntry: SleepEntry?
    @State private var errorMessage: String?

    private static let pageSize = 50

    var body: some View {
        List {
            ForEach(entries) { entry in
                SleepEntryRow(entry: entry) {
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
            AddSleepSheet(existingEntry: entry) {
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
        let page = sleepRepository.entries(offset: entries.count, limit: Self.pageSize)
        entries += page
        hasMore = page.count == Self.pageSize
    }

    /// Re-reads everything loaded so far in one fetch — an edit can change an
    /// entry's date and therefore its position in the ordering.
    private func reloadLoadedWindow() {
        let limit = max(entries.count, Self.pageSize)
        entries = sleepRepository.entries(offset: 0, limit: limit)
        hasMore = entries.count == limit
    }

    private func deleteEntry(_ entry: SleepEntry) async {
        do {
            try await sleepRepository.deleteEntry(id: entry.id)
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            entries.removeAll { $0.id == entry.id }
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

// MARK: - Add / Edit Sleep Sheet

struct AddSleepSheet: View {
    @Environment(SleepRepository.self) private var sleepRepository
    @Environment(\.dismiss) private var dismiss

    let existingEntry: SleepEntry?
    let onSaved: () -> Void

    @State private var hours = 7
    @State private var minutes = 30
    @State private var quality = 7.0
    @State private var date = Date()
    @State private var timesEnabled = false
    @State private var bedtimeTime = Calendar.current.date(
        bySettingHour: 23, minute: 0, second: 0, of: Date()
    ) ?? Date()
    @State private var wakeTimeTime = Calendar.current.date(
        bySettingHour: 7, minute: 0, second: 0, of: Date()
    ) ?? Date()
    @State private var wakeUpsText = ""
    @State private var notes = ""
    @State private var isSaving = false
    @State private var errorMessage: String?

    init(existingEntry: SleepEntry? = nil, onSaved: @escaping () -> Void) {
        self.existingEntry = existingEntry
        self.onSaved = onSaved
    }

    private var durationMinutes: Int {
        hours * 60 + minutes
    }

    private var isValid: Bool {
        durationMinutes > 0 && durationMinutes <= 1440
    }

    var body: some View {
        NavigationStack {
            List {
                LedgerScreenHeader(
                    eyebrow: L10n.sleep,
                    title: existingEntry != nil ? L10n.edit : L10n.logSleep
                ) {
                    Button(L10n.close) { dismiss() }
                        .buttonStyle(.ledgerQuiet)
                }
                .padding(.bottom, 10)
                .ledgerBlockRow(top: 16)
                AddSleepFields(
                    hours: $hours,
                    minutes: $minutes,
                    quality: $quality,
                    date: $date,
                    timesEnabled: $timesEnabled,
                    bedtime: $bedtimeTime,
                    wakeTime: $wakeTimeTime,
                    wakeUps: $wakeUpsText,
                    notes: $notes
                )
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
                    .disabled(!isValid || isSaving)
                }
            }
            .keyboardDismissable()
            .onAppear { prefill() }
            .onChange(of: timesEnabled) { _, enabled in
                if enabled { syncDurationFromTimes() }
            }
            .onChange(of: bedtimeTime) { _, _ in
                if timesEnabled { syncDurationFromTimes() }
            }
            .onChange(of: wakeTimeTime) { _, _ in
                if timesEnabled { syncDurationFromTimes() }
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
        .ledgerSheet()
    }

    // MARK: - Time helpers

    /// Absolute bed/wake timestamps anchored on the entry date (the wake day);
    /// a bedtime at or after the wake time-of-day belongs to the prior evening.
    private func resolvedTimes() -> (bedtime: Date, wakeTime: Date)? {
        guard timesEnabled else { return nil }
        let calendar = Calendar.current
        let dayStart = calendar.startOfDay(for: date)
        let bedComponents = calendar.dateComponents([.hour, .minute], from: bedtimeTime)
        let wakeComponents = calendar.dateComponents([.hour, .minute], from: wakeTimeTime)
        guard let wake = calendar.date(byAdding: wakeComponents, to: dayStart),
              var bed = calendar.date(byAdding: bedComponents, to: dayStart)
        else { return nil }
        if bed >= wake {
            bed = bed.adding(days: -1)
        }
        return (bed, wake)
    }

    private func syncDurationFromTimes() {
        guard let (bed, wake) = resolvedTimes() else { return }
        let total = Int(wake.timeIntervalSince(bed) / 60)
        hours = min(total / 60, 23)
        minutes = total % 60
    }

    // MARK: - Prefill / Save

    private func prefill() {
        guard let entry = existingEntry else { return }
        hours = min(entry.durationMinutes / 60, 23)
        minutes = entry.durationMinutes % 60
        quality = entry.quality
        if let d = DateFormatting.date(from: entry.entryDate) {
            date = d
        }
        if let bedtimeString = entry.bedtime, let bed = DateFormatting.isoDateTime(from: bedtimeString),
           let wakeString = entry.wakeTime, let wake = DateFormatting.isoDateTime(from: wakeString)
        {
            timesEnabled = true
            bedtimeTime = bed
            wakeTimeTime = wake
        }
        if let wakeUps = entry.wakeUps {
            wakeUpsText = "\(wakeUps)"
        }
        notes = entry.notes ?? ""
    }

    private func save() async {
        guard isValid else { return }
        isSaving = true
        let dateStr = DateFormatting.isoString(from: date)
        let times = resolvedTimes()
        let bedtimeIso = times.map { DateFormatting.isoDateTimeString(from: $0.bedtime) }
        let wakeTimeIso = times.map { DateFormatting.isoDateTimeString(from: $0.wakeTime) }
        let wakeUps = wakeUpsText.isEmpty ? nil : Int(wakeUpsText)

        do {
            if let existing = existingEntry {
                // The form always shows the entry's full current state, so every
                // clearable field is sent explicitly (`.some`) rather than
                // omitted — an emptied field must reach the server as a null or
                // the old value survives the edit.
                let update = SleepUpdate(
                    durationMinutes: durationMinutes,
                    quality: quality,
                    entryDate: dateStr,
                    bedtime: .some(bedtimeIso),
                    wakeTime: .some(wakeTimeIso),
                    wakeUps: .some(wakeUps),
                    notes: .some(notes.isEmpty ? nil : notes)
                )
                try await sleepRepository.updateEntry(id: existing.id, update)
            } else {
                let create = SleepCreate(
                    durationMinutes: durationMinutes,
                    quality: quality,
                    entryDate: dateStr,
                    bedtime: bedtimeIso,
                    wakeTime: wakeTimeIso,
                    wakeUps: wakeUps,
                    notes: notes.isEmpty ? nil : notes
                )
                try await sleepRepository.createEntry(create)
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

/// The sleep sheet's rows: the day, the duration as hours and minutes in
/// outlined mono fields, the quality on a slider, bed and wake times, the
/// wake-ups and a note, as on Android.
private struct AddSleepFields: View {
    @Binding var hours: Int
    @Binding var minutes: Int
    @Binding var quality: Double
    @Binding var date: Date
    @Binding var timesEnabled: Bool
    @Binding var bedtime: Date
    @Binding var wakeTime: Date
    @Binding var wakeUps: String
    @Binding var notes: String

    var body: some View {
        LedgerDateRow(L10n.date, selection: $date)
            .ledgerListRow()
        SleepDurationRow(hours: $hours, minutes: $minutes)
            .ledgerListRow()
        SleepQualityRow(quality: $quality)
            .ledgerListRow()
        LedgerToggleRow(L10n.bedAndWakeTimes, isOn: $timesEnabled)
            .ledgerListRow()
        if timesEnabled {
            LedgerTimeRow(L10n.bedtime, selection: $bedtime)
                .ledgerListRow()
            LedgerTimeRow(L10n.wakeTime, selection: $wakeTime)
                .ledgerListRow()
        }
        LedgerFieldRow(L10n.wakeUps, fieldWidth: 96) {
            TextField("0", text: $wakeUps)
                .keyboardType(.numberPad)
        }
        .ledgerListRow()
        LedgerTextArea(title: L10n.notes, text: $notes)
            .ledgerBlockRow(top: 16)
    }
}

/// "Quality" with its mono score, the Ledger slider from 1 to 10, and the
/// two ends of the scale under it.
private struct SleepQualityRow: View {
    @Binding var quality: Double

    private var score: String {
        "\(Int(quality.rounded()))/10"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(alignment: .firstTextBaseline) {
                LedgerRowLabel(label: L10n.sleepQuality)
                Text(verbatim: score)
                    .ledgerType(.rowValueLarge)
                    .foregroundStyle(Ledger.ink)
                    .accessibilityHidden(true)
            }
            LedgerSlider(
                value: $quality,
                range: 1 ... 10,
                step: 1,
                accessibilityLabel: L10n.sleepQuality,
                accessibilityValue: score
            )
            HStack {
                Text(L10n.sleepQualityPoor)
                Spacer(minLength: 8)
                Text(L10n.sleepQualityGreat)
            }
            .ledgerType(.label)
            .foregroundStyle(Ledger.secondary)
            .accessibilityHidden(true)
        }
        .padding(.vertical, 10)
    }
}

/// "Duration" with the hours and minutes in two compact mono fields.
private struct SleepDurationRow: View {
    @Binding var hours: Int
    @Binding var minutes: Int

    /// Digits only, clamped to the field's range; an emptied field reads 0.
    private func digits(_ binding: Binding<Int>, max upper: Int) -> Binding<String> {
        Binding(
            get: { "\(binding.wrappedValue)" },
            set: { text in
                let value = Int(text.filter(\.isNumber).prefix(3)) ?? 0
                binding.wrappedValue = min(max(value, 0), upper)
            }
        )
    }

    var body: some View {
        LedgerFormRow(L10n.sleepDuration) {
            HStack(spacing: 8) {
                SleepDurationField(text: digits($hours, max: 23), unit: L10n.ledgerBodyHoursUnit, label: L10n.hours)
                SleepDurationField(text: digits($minutes, max: 59), unit: L10n.minutesShort, label: L10n.minutes)
            }
        }
    }
}

private struct SleepDurationField: View {
    @Binding var text: String
    let unit: String
    let label: String

    @ScaledMetric(relativeTo: .body) private var fieldWidth: CGFloat = 80

    var body: some View {
        LedgerCompactField(label: label, suffix: unit) {
            TextField("0", text: $text)
                .keyboardType(.numberPad)
        }
        .frame(width: fieldWidth)
    }
}
