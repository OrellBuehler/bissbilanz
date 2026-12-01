import SwiftUI

/// A time setting as a ledger row: label left, the time in mono right; a tap
/// opens hour and minute wheels under the row and a second tap closes them.
/// The Ledger counterpart of `TimePickerRow` (time only), with the same
/// reason for the wheels: each writes its own field straight into the binding,
/// where the system `DatePicker` was seen to leave the binding on the old time.
struct LedgerTimeRow: View {
    let label: String
    @Binding var selection: Date
    var divider = true

    @State private var isExpanded = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    init(_ label: String, selection: Binding<Date>, divider: Bool = true) {
        self.label = label
        _selection = selection
        self.divider = divider
    }

    private var valueText: String {
        DateFormatting.timeString(from: selection)
    }

    private var clock: DateComponents {
        Calendar.current.dateComponents([.hour, .minute], from: selection)
    }

    private var hourBinding: Binding<Int> {
        Binding(
            get: { clock.hour ?? 0 },
            set: { selection = DateFormatting.replacingClock(of: selection, hour: $0) }
        )
    }

    private var minuteBinding: Binding<Int> {
        Binding(
            get: { clock.minute ?? 0 },
            set: { selection = DateFormatting.replacingClock(of: selection, minute: $0) }
        )
    }

    var body: some View {
        VStack(spacing: 0) {
            Button {
                withAnimation(reduceMotion ? nil : .snappy(duration: 0.2)) { isExpanded.toggle() }
            } label: {
                SettingRowFrame(divider: divider && !isExpanded) {
                    HStack(spacing: 12) {
                        SettingLabel(label: label)
                        Text(valueText)
                            .ledgerType(.stepper)
                            .foregroundStyle(isExpanded ? Ledger.ink : Ledger.secondary)
                        SettingRowMark(systemImage: isExpanded ? "chevron.up" : "chevron.down")
                    }
                }
            }
            .buttonStyle(.ledgerPress)
            .accessibilityLabel(label)
            .accessibilityValue(valueText)

            if isExpanded {
                HStack(spacing: 0) {
                    LedgerClockWheel(selection: hourBinding, range: 0 ..< 24)
                    Text(":")
                        .ledgerType(.valueLarge)
                        .foregroundStyle(Ledger.secondary)
                        .accessibilityHidden(true)
                    LedgerClockWheel(selection: minuteBinding, range: 0 ..< 60)
                }
                .frame(height: 150)
                .ledgerDivider(divider)
            }
        }
    }
}

/// One wheel of `LedgerTimeRow`: two-digit mono numbers.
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
