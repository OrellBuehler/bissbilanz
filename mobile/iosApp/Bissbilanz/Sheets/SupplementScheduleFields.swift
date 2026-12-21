import SwiftUI

/// How often a supplement is due and at what time of day. Repeats is Days, Weeks or Months; the
/// interval counts them, Weeks picks weekdays (Monday first), Months picks days of the month, and
/// an interval above one counts from a starting day. A last line says when it is next due.
struct SupplementScheduleFields: View {
    @Binding var schedule: SupplementScheduleDraft
    @Binding var timeOfDay: String

    private static let timesOfDay = ["morning", "noon", "evening", "anytime"]

    private static func timeOfDayLabel(_ time: String) -> String {
        switch time {
        case "morning": L10n.morning
        case "noon": L10n.noon
        case "evening": L10n.evening
        default: L10n.anytime
        }
    }

    var body: some View {
        LedgerSectionHeader(L10n.schedule)
            .ledgerBlockRow(top: 26)
        SupplementRepeatRows(schedule: $schedule)
        switch schedule.frequency {
        case .daily:
            EmptyView()
        case .weekly:
            SupplementWeekdayRow(weekdays: $schedule.weekdays)
        case .monthly:
            SupplementMonthDayRows(schedule: $schedule)
        }
        if schedule.needsStartDate {
            SupplementStartRow(startDay: $schedule.startDay)
        }
        LedgerChoiceRow(
            L10n.timeOfDay,
            selection: $timeOfDay,
            options: Self.timesOfDay,
            title: { Self.timeOfDayLabel($0) }
        )
        .ledgerListRow()
        if let rule = schedule.rule {
            LedgerFormNote(summary(of: rule))
                .ledgerBlockRow(top: 10)
        }
    }

    private func summary(of rule: ScheduleRule) -> String {
        L10n.supplementScheduleSummary(
            label: L10n.supplementScheduleLabel(rule),
            nextDay: schedule.nextDueDay,
            today: schedule.today
        )
    }
}

/// The unit (Days, Weeks, Months) and how many of them make one cycle.
private struct SupplementRepeatRows: View {
    @Binding var schedule: SupplementScheduleDraft

    private var frequency: Binding<ScheduleRule.Frequency> {
        Binding(
            get: { schedule.frequency },
            set: { newValue in schedule.setFrequency(newValue) }
        )
    }

    private var amount: String {
        "\(schedule.interval) \(L10n.supplementScheduleUnit(schedule.interval, schedule.frequency))"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            LedgerRowLabel(label: L10n.supplementScheduleRepeats)
            LedgerSegmentedRange(
                selection: frequency,
                options: ScheduleRule.Frequency.allCases,
                label: { L10n.supplementScheduleFrequency($0) },
                accessibilityLabel: L10n.supplementScheduleRepeats,
                isNumeric: false
            )
        }
        .padding(.vertical, 10)
        .ledgerListRow()
        LedgerRowFrame {
            HStack(spacing: 12) {
                LedgerRowLabel(label: L10n.supplementScheduleInterval)
                LedgerStepper(
                    value: amount,
                    accessibilityLabel: L10n.supplementScheduleInterval,
                    accessibilityValue: amount,
                    canDecrement: schedule.interval > 1,
                    canIncrement: schedule.interval < ScheduleRule.maxInterval(schedule.frequency),
                    onDecrement: { schedule.setInterval(schedule.interval - 1) },
                    onIncrement: { schedule.setInterval(schedule.interval + 1) },
                    entry: LedgerStepperEntry(
                        number: String(schedule.interval),
                        suffix: L10n.supplementScheduleUnit(schedule.interval, schedule.frequency)
                    ) { typed in
                        schedule.setInterval(typed: typed)
                    }
                )
            }
        }
        .ledgerListRow()
    }
}

/// Seven weekday segments, Monday first; `weekdays` keeps the server's Sun=0..Sat=6 numbers.
private struct SupplementWeekdayRow: View {
    @Binding var weekdays: Set<Int>

    private static let mondayFirst = [1, 2, 3, 4, 5, 6, 0]

    private var picked: Binding<Set<Int>> {
        Binding(
            get: { Set(weekdays.map { ScheduleRule.mondayIndex(of: $0) }) },
            set: { indices in weekdays = Set(indices.map { Self.mondayFirst[$0 % 7] }) }
        )
    }

    var body: some View {
        let names = L10n.supplementWeekdays
        VStack(alignment: .leading, spacing: 8) {
            LedgerWeekdayPicker(selection: picked, labels: Self.mondayFirst.map { names[$0] })
            if weekdays.isEmpty {
                LedgerFormNote(L10n.supplementDaysRequired, tint: Ledger.destructive)
            }
        }
        .padding(.vertical, 10)
        .ledgerListRow()
    }
}

/// The days of the month as a grid of 1 to 31, "Last day" as a switch under it, and a note when a
/// short month would skip a picked day.
private struct SupplementMonthDayRows: View {
    @Binding var schedule: SupplementScheduleDraft

    private var lastDay: Binding<Bool> {
        Binding(
            get: { schedule.monthDays.contains(ScheduleRule.lastDay) },
            set: { isOn in
                if isOn {
                    schedule.monthDays.insert(ScheduleRule.lastDay)
                } else {
                    schedule.monthDays.remove(ScheduleRule.lastDay)
                }
            }
        )
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            LedgerRowLabel(label: L10n.supplementScheduleMonthDays)
            SupplementMonthDayGrid(days: $schedule.monthDays)
        }
        .padding(.vertical, 10)
        .ledgerListRow()
        LedgerToggleRow(L10n.supplementScheduleLastDay, isOn: lastDay)
            .ledgerListRow()
        if schedule.isMissingDays {
            LedgerFormNote(L10n.supplementDaysRequired, tint: Ledger.destructive)
                .ledgerBlockRow(top: 8)
        } else if schedule.hasShortMonthDay {
            LedgerFormNote(L10n.supplementScheduleShortMonths)
                .ledgerBlockRow(top: 8)
        }
    }
}

/// 1 to 31 in rows of seven; a picked day is solid ink, the others an outline.
private struct SupplementMonthDayGrid: View {
    @Binding var days: Set<Int>

    private static let columns = 7
    private static let rows = 5
    private static let lastNumber = 31

    var body: some View {
        VStack(spacing: 6) {
            ForEach(0 ..< Self.rows, id: \.self) { row in
                HStack(spacing: 6) {
                    ForEach(0 ..< Self.columns, id: \.self) { column in
                        cell(row * Self.columns + column + 1)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func cell(_ day: Int) -> some View {
        if day <= Self.lastNumber {
            dayButton(day)
        } else {
            Color.clear
                .frame(maxWidth: .infinity, minHeight: Ledger.Metric.touchTarget)
                .accessibilityHidden(true)
        }
    }

    private func dayButton(_ day: Int) -> some View {
        let isSelected = days.contains(day)
        let shape = RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous)
        return Button {
            if isSelected {
                days.remove(day)
            } else {
                days.insert(day)
            }
        } label: {
            Text(String(day))
                .ledgerType(isSelected ? .metaLargeStrong : .metaLarge)
                .foregroundStyle(isSelected ? Ledger.onInk : Ledger.ink)
                .frame(maxWidth: .infinity, minHeight: Ledger.Metric.touchTarget)
                .background(isSelected ? Ledger.ink : Ledger.ground, in: shape)
                .overlay {
                    shape.strokeBorder(isSelected ? Ledger.ink : Ledger.hairline, lineWidth: Ledger.Metric.hairline)
                }
                .contentShape(shape)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

/// The day an interval above one is counted from, with a line that says so.
private struct SupplementStartRow: View {
    @Binding var startDay: String

    private var date: Binding<Date> {
        Binding(
            get: { DateFormatting.date(from: startDay) ?? AppClock.now },
            set: { picked in startDay = DateFormatting.isoString(from: picked) }
        )
    }

    var body: some View {
        LedgerDateRow(L10n.supplementScheduleStarting, selection: date)
            .ledgerListRow()
        LedgerFormNote(L10n.supplementScheduleStartHint)
            .ledgerBlockRow(top: 8)
    }
}
