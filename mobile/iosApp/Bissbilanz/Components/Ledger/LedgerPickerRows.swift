import SwiftUI

// Date and time rows that open their pickers in place, under the row: label
// left, the value in mono and a calendar or clock mark right, like the other
// form rows. The pickers write the app's language.

// MARK: - Date row

/// A date: tapping the row opens the graphical calendar under it (tinted ink,
/// month and weekday names in the app's language) and a second tap closes it.
struct LedgerDateRow: View {
    let label: String
    @Binding var selection: Date
    var range: ClosedRange<Date>
    var divider: Bool?

    @State private var isExpanded = LedgerPickerLaunch.startsExpanded("date")
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.ledgerRowDividers) private var rowDividers

    init(
        _ label: String,
        selection: Binding<Date>,
        in range: ClosedRange<Date> = DateFormatting.entryDateRange,
        divider: Bool? = nil
    ) {
        self.label = label
        _selection = selection
        self.range = range
        self.divider = divider
    }

    /// "Today", "Yesterday" in words; any other day as a date in mono.
    private var isRelative: Bool {
        let calendar = Calendar.current
        let days = calendar.dateComponents(
            [.day],
            from: calendar.startOfDay(for: AppClock.now),
            to: calendar.startOfDay(for: selection)
        ).day
        return days.map { abs($0) <= 1 } ?? false
    }

    private var valueText: String {
        isRelative ? L10n.dayLabel(selection) : LedgerDateFormat.day(selection)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                withAnimation(reduceMotion ? nil : .snappy(duration: 0.25)) { isExpanded.toggle() }
            } label: {
                LedgerRowFrame(divider: false) {
                    HStack(spacing: 12) {
                        LedgerRowLabel(label: label)
                        HStack(spacing: 6) {
                            LedgerRowValue(
                                text: valueText,
                                isNumeric: !isRelative,
                                color: isExpanded ? Ledger.ink : Ledger.secondary
                            )
                            LedgerRowMark(systemImage: "calendar")
                        }
                    }
                }
            }
            .buttonStyle(.ledgerPress)
            .accessibilityLabel(label)
            .accessibilityValue(LedgerDateFormat.day(selection))
            .accessibilityHint(isExpanded ? L10n.collapse : L10n.expand)

            if isExpanded {
                DatePicker(label, selection: $selection, in: range, displayedComponents: .date)
                    .datePickerStyle(.graphical)
                    .labelsHidden()
                    .tint(Ledger.ink)
                    .environment(\.locale, LedgerDateFormat.locale)
                    .padding(.bottom, 8)
            }
        }
        .ledgerDivider(divider ?? rowDividers)
    }
}

// MARK: - Time row

/// A time, optionally with its day: tapping the row opens hour and minute
/// wheels (and a day wheel) under it. The wheels are plain integer pickers,
/// each writing only its own field straight into the binding the moment it
/// changes: the system `DatePicker` wheel, compact or inline, reports a value
/// only when its UIKit control fires, and that was observed to leave the
/// binding (and the row) on the old time while the wheel showed the new one.
struct LedgerTimeRow: View {
    private let label: String?
    @Binding private var selection: Date
    private let supportingText: String?
    private let range: ClosedRange<Date>?
    private let components: DatePickerComponents
    private let divider: Bool?

    @State private var isExpanded = LedgerPickerLaunch.startsExpanded("time")
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.ledgerRowDividers) private var rowDividers

    init(
        _ label: String? = nil,
        selection: Binding<Date>,
        supportingText: String? = nil,
        in range: ClosedRange<Date>? = nil,
        displayedComponents components: DatePickerComponents = .hourAndMinute,
        divider: Bool? = nil
    ) {
        self.label = label
        _selection = selection
        self.supportingText = supportingText
        self.range = range
        self.components = components
        self.divider = divider
    }

    private var valueText: String {
        guard components.contains(.date) else { return DateFormatting.timeString(from: selection) }
        return "\(LedgerDateFormat.day(selection)) \(DateFormatting.timeString(from: selection))"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                withAnimation(reduceMotion ? nil : .snappy(duration: 0.25)) { isExpanded.toggle() }
            } label: {
                LedgerRowFrame(divider: false) {
                    HStack(spacing: 12) {
                        if let label {
                            LedgerRowLabel(label: label, supportingText: supportingText)
                        }
                        HStack(spacing: 6) {
                            LedgerRowValue(
                                text: valueText,
                                isNumeric: true,
                                color: isExpanded ? Ledger.ink : Ledger.secondary
                            )
                            LedgerRowMark(systemImage: "clock")
                        }
                        if label == nil { Spacer(minLength: 0) }
                    }
                }
            }
            .buttonStyle(.ledgerPress)
            .accessibilityLabel(label ?? valueText)
            .accessibilityValue(valueText)
            .accessibilityHint(isExpanded ? L10n.collapse : L10n.expand)

            if isExpanded {
                VStack(spacing: 0) {
                    if components.contains(.date) {
                        dayWheel
                    }
                    LedgerClockWheels(hour: hourBinding, minute: minuteBinding)
                }
                .frame(maxWidth: .infinity)
                .padding(.bottom, 8)
            }
        }
        .ledgerDivider(divider ?? rowDividers)
    }

    private var clock: DateComponents {
        Calendar.current.dateComponents([.hour, .minute], from: selection)
    }

    private func commit(_ value: Date) {
        guard let range else {
            selection = value
            return
        }
        selection = min(max(value, range.lowerBound), range.upperBound)
    }

    private var hourBinding: Binding<Int> {
        Binding(
            get: { clock.hour ?? 0 },
            set: { commit(DateFormatting.replacingClock(of: selection, hour: $0)) }
        )
    }

    private var minuteBinding: Binding<Int> {
        Binding(
            get: { clock.minute ?? 0 },
            set: { commit(DateFormatting.replacingClock(of: selection, minute: $0)) }
        )
    }

    private var dayBinding: Binding<Date> {
        Binding(
            get: { selection },
            set: { commit(DateFormatting.replacingDay(of: selection, with: $0)) }
        )
    }

    private var dayWheel: some View {
        DatePicker(
            "",
            selection: dayBinding,
            in: range ?? DateFormatting.entryDateRange,
            displayedComponents: .date
        )
        .datePickerStyle(.wheel)
        .labelsHidden()
        .tint(Ledger.ink)
        .environment(\.locale, LedgerDateFormat.locale)
    }
}

/// Hour and minute wheels with mono figures, the colon between them; the
/// selection band is the system's own.
struct LedgerClockWheels: View {
    @Binding var hour: Int
    @Binding var minute: Int

    var body: some View {
        HStack(spacing: 0) {
            LedgerClockWheel(selection: $hour, range: 0 ..< 24)
            Text(":")
                .ledgerType(.valueLarge)
                .foregroundStyle(Ledger.secondary)
                .accessibilityHidden(true)
            LedgerClockWheel(selection: $minute, range: 0 ..< 60)
        }
        .frame(height: 150)
    }
}

/// One wheel of `LedgerClockWheels`: two-digit mono numbers.
private struct LedgerClockWheel: View {
    @Binding var selection: Int
    let range: Range<Int>

    var body: some View {
        Picker("", selection: $selection) {
            ForEach(range, id: \.self) { number in
                Text(String(format: "%02d", number))
                    .ledgerType(.valueLarge)
                    .foregroundStyle(Ledger.ink)
                    .tag(number)
            }
        }
        .pickerStyle(.wheel)
        .labelsHidden()
        .frame(maxWidth: .infinity)
        .clipped()
    }
}

/// Debug store-screenshot runs only: a capture can ask the date or time rows
/// to start open (`-store_screenshot_expand date`). Closed in every other run.
private enum LedgerPickerLaunch {
    static func startsExpanded(_ picker: String) -> Bool {
        #if DEBUG
        StoreScreenshotSeed.expands(picker)
        #else
        false
        #endif
    }
}
