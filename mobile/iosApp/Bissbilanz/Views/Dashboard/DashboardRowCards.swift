import SwiftUI

// The dashboard's small sections as Ledger groups: a section header with an
// ink rule, then rows with hairlines. Each section keeps its own toggle and
// position in the dashboard layout (`DashboardSection`).

struct DashboardFastingCard: View {
    @Environment(FastingTimerManager.self) private var fastingManager

    var body: some View {
        NavigationLink {
            FastingView()
        } label: {
            DashboardFastingCardLabel(session: fastingManager.session)
        }
        .buttonStyle(.ledgerPress)
        .accessibilityElement(children: .combine)
    }
}

private struct DashboardFastingCardLabel: View {
    let session: FastingSession?

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(L10n.fasting) {
                if let session {
                    Text(L10n.fastingTargetHours(session.targetHours))
                        .ledgerType(.metaLarge)
                        .foregroundStyle(Ledger.secondary)
                }
            }
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                if let session {
                    Text(timerInterval: session.elapsedRange, countsDown: false)
                        .ledgerType(.value)
                        .foregroundStyle(Ledger.ink)
                        // Date-relative Text is greedy about width.
                        .frame(maxWidth: 140, alignment: .leading)
                } else {
                    Text(L10n.startFast)
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.ink)
                }
                Spacer(minLength: 8)
                Image(systemName: "chevron.right")
                    .font(.ledger(.footnote, weight: .semibold))
                    .foregroundStyle(Ledger.tertiary)
                    .accessibilityHidden(true)
            }
            .padding(.vertical, 10)
            .frame(minHeight: Ledger.Metric.rowHeight)
            .ledgerDivider()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
    }
}

struct DashboardFastingDayCard: View {
    let isOn: Bool
    let onToggle: () -> Void

    var body: some View {
        Toggle(isOn: Binding(get: { isOn }, set: { _ in onToggle() })) {
            VStack(alignment: .leading, spacing: 2) {
                Text(L10n.fastingDay)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.ink)
                Text(L10n.fastingDayDescription)
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.vertical, 10)
        .frame(minHeight: Ledger.Metric.rowHeight)
        .ledgerDivider()
        .accessibilityHint(L10n.fastingDayDescription)
    }
}

/// One body metric as a small ledger group: header, mono value, caption.
private struct DashboardMetricBlock: View {
    let title: String
    let value: String?
    let placeholder: String
    let caption: String
    let fillHeight: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            LedgerSectionHeader(title) {
                Image(systemName: "chevron.right")
                    .font(.ledger(.caption, weight: .semibold))
                    .foregroundStyle(Ledger.tertiary)
                    .accessibilityHidden(true)
            }
            if let value {
                Text(value)
                    .ledgerType(.value)
                    .foregroundStyle(Ledger.ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            } else {
                Text(placeholder)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.secondary)
            }
            if !caption.isEmpty {
                Text(caption)
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
                    .lineLimit(2)
            }
        }
        .padding(.bottom, 4)
        .frame(maxWidth: .infinity, maxHeight: fillHeight ? .infinity : nil, alignment: .topLeading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

struct DashboardWeightCard: View {
    let entry: WeightEntry
    let caption: String
    let fillHeight: Bool

    var body: some View {
        DashboardMetricBlock(
            title: L10n.weight,
            value: MacroFormat.kg(entry.weightKg),
            placeholder: "",
            caption: caption,
            fillHeight: fillHeight
        )
    }
}

struct DashboardSleepCard: View {
    let sleep: SleepEntry?
    let caption: String
    let fillHeight: Bool

    var body: some View {
        DashboardMetricBlock(
            title: L10n.sleep,
            value: sleep.map { formatSleepDuration($0.durationMinutes) },
            placeholder: L10n.logSleep,
            caption: sleep.map { "\(formatSleepQuality($0.quality))/10 \u{00B7} \(caption)" } ?? "",
            fillHeight: fillHeight
        )
    }
}

struct DashboardSupplementsCard: View {
    let items: [SupplementChecklist]
    let onToggle: (SupplementChecklist) -> Void

    private var takenCount: Int {
        items.count(where: \.taken)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(L10n.supplements) {
                Text("\(takenCount)/\(items.count)")
                    .ledgerType(.rowValueStrong)
                    .foregroundStyle(takenCount == items.count ? Ledger.positive : Ledger.ink)
            }
            ForEach(items) { item in
                DashboardSupplementRow(item: item) { onToggle(item) }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct DashboardSupplementRow: View {
    let item: SupplementChecklist
    let onToggle: () -> Void

    var body: some View {
        Button(action: onToggle) {
            HStack(spacing: 10) {
                Text(item.supplement.name)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(item.taken ? Ledger.secondary : Ledger.ink)
                    .strikethrough(item.taken, color: Ledger.tertiary)
                Spacer(minLength: 8)
                Image(systemName: item.taken ? "checkmark.circle.fill" : "circle")
                    .font(.ledger(.title3))
                    .foregroundStyle(item.taken ? Ledger.positive : Ledger.tertiary)
                    .accessibilityHidden(true)
            }
            .frame(minHeight: Ledger.Metric.touchTarget)
            .ledgerDivider()
            .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(item.supplement.name)
        .accessibilityValue(item.taken ? L10n.markTaken : L10n.notTakenYet)
        .accessibilityAddTraits(item.taken ? .isSelected : [])
    }
}
