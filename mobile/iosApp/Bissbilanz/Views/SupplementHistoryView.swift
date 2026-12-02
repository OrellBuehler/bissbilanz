import SwiftUI

/// What was taken over a period: the period as two date rows, the total as
/// the figure, then a ledger per day.
struct SupplementHistoryView: View {
    @Environment(SupplementRepository.self) private var supplementRepository

    @State private var history: [SupplementHistoryItem] = []
    @State private var isLoading = true
    @State private var startDate = Date().adding(days: -30)
    @State private var endDate = Date()

    /// history is a flat list of (supplementId, date) taken events. Group by date
    /// for display without losing the day-indexed layout of the old UI.
    private var historyByDate: [(date: String, items: [SupplementHistoryItem])] {
        let grouped = Dictionary(grouping: history, by: { $0.date })
        return grouped
            .map { (date: $0.key, items: $0.value) }
            .sorted { $0.date > $1.date }
    }

    var body: some View {
        List {
            SupplementHistoryPeriod(startDate: $startDate, endDate: $endDate)
            if isLoading {
                ProgressView()
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 40)
                    .ledgerBlockRow()
            } else if history.isEmpty {
                LedgerEmptyState(title: L10n.supplementHistory, message: L10n.noHistoryForPeriod)
                    .ledgerBlockRow()
            } else {
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Text(verbatim: "\(history.count)")
                        .ledgerType(.figure)
                        .foregroundStyle(Ledger.ink)
                    Text(L10n.taken)
                        .ledgerType(.unit)
                        .foregroundStyle(Ledger.ink)
                }
                .accessibilityElement(children: .combine)
                .ledgerBlockRow(top: 26)
                ForEach(historyByDate, id: \.date) { day in
                    SupplementHistoryDay(date: day.date, items: day.items)
                }
            }
            Color.clear
                .ledgerBlockRow(top: 0, bottom: Ledger.Metric.screenPadding)
        }
        .ledgerList()
        .environment(\.defaultMinListRowHeight, 0)
        .navigationTitle(L10n.supplementHistory)
        .navigationBarTitleDisplayMode(.inline)
        .task { await loadData() }
        .onChange(of: startDate) { _, _ in
            Task { await loadData() }
        }
        .onChange(of: endDate) { _, _ in
            Task { await loadData() }
        }
    }

    private func loadData() async {
        // Belt and braces for the bounded pickers: an inverted range would ask
        // the server for `startDate > endDate` and always come back empty.
        if startDate > endDate {
            let earlier = endDate
            endDate = startDate
            startDate = earlier
        }
        let start = startDate.isoDateString
        let end = endDate.isoDateString
        history = supplementRepository.localHistory(startDate: start, endDate: end)
        isLoading = history.isEmpty
        // Server-computed history; the repository falls back to cached logs offline.
        history = await supplementRepository.history(startDate: start, endDate: end)
        isLoading = false
    }
}

/// The period as "From" and "To" date rows. Each is bounded by the other, so
/// "from" can never be moved past "to" (or the other way round).
private struct SupplementHistoryPeriod: View {
    @Binding var startDate: Date
    @Binding var endDate: Date

    var body: some View {
        LedgerSectionHeader(L10n.period)
            .ledgerBlockRow(top: 12)
        LedgerDateRow(
            L10n.from,
            selection: $startDate,
            in: DateFormatting.entryDateRange.lowerBound ... endDate
        )
        .ledgerListRow()
        LedgerDateRow(
            L10n.to,
            selection: $endDate,
            in: startDate ... max(DateFormatting.entryDateRange.upperBound, startDate)
        )
        .ledgerListRow()
        .ledgerGroupEnd()
    }
}

/// One day: its date as the section header with the count taken, then each
/// supplement with a positive check and the time it was logged.
private struct SupplementHistoryDay: View {
    let date: String
    let items: [SupplementHistoryItem]

    private var title: String {
        LedgerDateFormat.day(isoDay: date)
    }

    var body: some View {
        LedgerSectionHeader(title) {
            Text(L10n.ledgerBodyTakenCount(items.count))
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
        }
        .ledgerBlockRow(top: 26)
        ForEach(items) { item in
            SupplementHistoryRow(item: item)
                .ledgerListRow()
                .ledgerGroupEnd(item.id == items.last?.id)
        }
    }
}

private struct SupplementHistoryRow: View {
    let item: SupplementHistoryItem

    @ScaledMetric(relativeTo: .subheadline) private var minHeight: CGFloat = Ledger.Metric.rowHeight

    /// The logged time of day when the server sent a timestamp, else as sent.
    private var takenText: String {
        DateFormatting.isoDateTime(from: item.takenAt).map(DateFormatting.timeString(from:)) ?? item.takenAt
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Image(systemName: "checkmark")
                .font(.ledger(.footnote, weight: .bold))
                .foregroundStyle(Ledger.positive)
                .accessibilityHidden(true)
            Text(item.supplementName)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.ink)
                .lineLimit(2)
                .frame(maxWidth: .infinity, alignment: .leading)
            Text(takenText)
                .ledgerType(.rowValue)
                .foregroundStyle(Ledger.secondary)
                .lineLimit(1)
        }
        .padding(.vertical, 8)
        .frame(minHeight: minHeight)
        .accessibilityElement(children: .combine)
    }
}
