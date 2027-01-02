import SwiftUI

// MARK: - Toggle

/// Installed app-wide by `ledgerTheme()`: an outlined ink capsule that fills
/// with ink when on. VoiceOver gets a native switch through
/// `accessibilityRepresentation`.
struct LedgerToggleStyle: ToggleStyle {
    func makeBody(configuration: Configuration) -> some View {
        LedgerToggleBody(configuration: configuration)
    }
}

private struct LedgerToggleBody: View {
    let configuration: ToggleStyleConfiguration

    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.labelsVisibility) private var labelsVisibility
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Button {
            withAnimation(reduceMotion ? nil : .snappy(duration: 0.2)) {
                configuration.isOn.toggle()
            }
        } label: {
            HStack(spacing: 12) {
                if labelsVisibility != .hidden {
                    configuration.label
                    Spacer(minLength: 12)
                }
                LedgerSwitch(isOn: configuration.isOn)
            }
            // A borderless button centres a label that wraps.
            .multilineTextAlignment(.leading)
            .contentShape(Rectangle())
        }
        // Borderless keeps the tap inside a `List` in edit mode (the dashboard
        // layout), where plain buttons in a row stop receiving it.
        .buttonStyle(.borderless)
        .opacity(isEnabled ? 1 : 0.4)
        .accessibilityRepresentation {
            Toggle(isOn: configuration.$isOn) {
                configuration.label
            }
            .toggleStyle(.switch)
        }
    }
}

/// The switch graphic of `LedgerToggleStyle`.
struct LedgerSwitch: View {
    let isOn: Bool

    @ScaledMetric(relativeTo: .body) private var height: CGFloat = 28

    var body: some View {
        let knob = height - 8
        ZStack(alignment: isOn ? .trailing : .leading) {
            Capsule()
                .fill(isOn ? Ledger.ink : Ledger.ground)
            Capsule()
                .strokeBorder(Ledger.ink, lineWidth: Ledger.Metric.rule)
            Circle()
                .fill(isOn ? Ledger.onInk : Ledger.ink)
                .frame(width: knob, height: knob)
                .padding(.horizontal, 4)
        }
        .frame(width: height * 1.7, height: height)
        .accessibilityHidden(true)
    }
}

// MARK: - Progress

/// Installed app-wide by `ledgerTheme()`. Determinate progress is a thin ink
/// bar on a hairline track; indeterminate progress keeps the system spinner
/// in the secondary colour.
struct LedgerProgressViewStyle: ProgressViewStyle {
    @ViewBuilder
    func makeBody(configuration: Configuration) -> some View {
        if let fraction = configuration.fractionCompleted {
            VStack(alignment: .leading, spacing: 6) {
                if let label = configuration.label {
                    label
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.ink)
                }
                LedgerBar(value: fraction, tint: Ledger.ink, height: 6)
                if let current = configuration.currentValueLabel {
                    current
                        .ledgerType(.meta)
                        .foregroundStyle(Ledger.secondary)
                }
            }
        } else {
            VStack(spacing: 8) {
                ProgressView()
                    .progressViewStyle(.circular)
                    .tint(Ledger.secondary)
                if let label = configuration.label {
                    label
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                }
            }
        }
    }
}

// MARK: - Outlined field

extension View {
    /// The outlined field: 48 high, 1.5 ink outline, radius 10, optional
    /// leading icon, 16 text. Apply it to a `TextField` (or any input);
    /// `.controlSize(.small)` makes it 44 high for use inside a row. A modifier
    /// rather than a `TextFieldStyle`: that protocol's `_body` is not
    /// main-actor isolated, and wrapping the field from there trips Swift 6
    /// region checking.
    func ledgerOutlinedField(systemImage: String? = nil) -> some View {
        LedgerFieldChrome(systemImage: systemImage) { self }
    }
}

/// The chrome of an outlined field, usable around any input.
struct LedgerFieldChrome<Content: View>: View {
    var systemImage: String?
    var stroke: Color = Ledger.ink
    @ViewBuilder let content: Content

    @Environment(\.controlSize) private var controlSize
    @ScaledMetric(relativeTo: .body) private var height: CGFloat = Ledger.Metric.fieldHeight
    @ScaledMetric(relativeTo: .body) private var smallHeight: CGFloat = Ledger.Metric.controlHeight
    @ScaledMetric(relativeTo: .body) private var glyph: CGFloat = 17

    private var isSmall: Bool {
        controlSize == .small || controlSize == .mini
    }

    var body: some View {
        HStack(spacing: 10) {
            if let systemImage {
                Image(systemName: systemImage)
                    .font(.system(size: glyph, weight: .semibold))
                    .foregroundStyle(Ledger.ink)
                    .accessibilityHidden(true)
            }
            content
                .ledgerType(.body)
                .foregroundStyle(Ledger.ink)
        }
        .padding(.horizontal, isSmall ? 10 : 14)
        .frame(minHeight: isSmall ? smallHeight : height)
        .background(Ledger.ground, in: RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous)
                .strokeBorder(stroke, lineWidth: Ledger.Metric.rule)
        }
    }
}

// MARK: - Stepper

/// What makes a stepper's value a field: the number as typed (no unit), the
/// unit drawn after it, and what to do with a typed amount.
struct LedgerStepperEntry {
    let number: String
    var suffix: String = ""
    let onCommit: (Double) -> Void
}

/// Outlined stepper: 44-wide minus and plus around a mono value. Sits
/// directly beside the primary action it adjusts. VoiceOver treats it as one
/// adjustable element. With an `entry` the value is also a field: tapping it
/// selects the number, so an exact amount typed next replaces it.
struct LedgerStepper: View {
    let value: String
    let accessibilityLabel: String
    var accessibilityValue: String?
    var canDecrement = true
    var canIncrement = true
    /// 44 inline, 52 in a bottom bar.
    var height: CGFloat = Ledger.Metric.controlHeight
    let onDecrement: () -> Void
    let onIncrement: () -> Void
    var entry: LedgerStepperEntry?

    @ScaledMetric(relativeTo: .subheadline) private var valueWidth: CGFloat = 64
    @ScaledMetric(relativeTo: .body) private var glyph: CGFloat = 16
    @State private var steps = 0

    // VoiceOver gets a stepper without a field as one adjustable element; the workflow
    // UI tests tap its minus and plus by their identifiers, so their launch exposes them.
    #if DEBUG
    private static let exposesButtons = UITestLaunch.isRequested
    #else
    private static let exposesButtons = false
    #endif

    private var radius: CGFloat {
        height >= Ledger.Metric.largeControlHeight ? Ledger.Radius.large : Ledger.Radius.control
    }

    var body: some View {
        HStack(spacing: 0) {
            stepButton("minus", label: L10n.ledgerLess, enabled: canDecrement, action: decrement)
            Group {
                if let entry {
                    LedgerStepperField(entry: entry, steps: steps, accessibilityLabel: accessibilityLabel)
                } else {
                    Text(value)
                        .ledgerType(.stepper)
                        .foregroundStyle(Ledger.ink)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                        .contentTransition(.numericText())
                }
            }
            .frame(minWidth: valueWidth)
            stepButton("plus", label: L10n.ledgerMore, enabled: canIncrement, action: increment)
        }
        .frame(height: height)
        .background(Ledger.ground, in: RoundedRectangle(cornerRadius: radius, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: radius, style: .continuous)
                .strokeBorder(Ledger.ink, lineWidth: Ledger.Metric.rule)
        }
        .accessibilityElement(children: entry == nil && !Self.exposesButtons ? .ignore : .contain)
        .accessibilityLabel(accessibilityLabel)
        .accessibilityValue(accessibilityValue ?? value)
        .accessibilityIdentifier("stepper")
        .accessibilityAdjustableAction { direction in
            switch direction {
            case .increment: if canIncrement { increment() }
            case .decrement: if canDecrement { decrement() }
            @unknown default: break
            }
        }
    }

    private func decrement() {
        onDecrement()
        steps += 1
    }

    private func increment() {
        onIncrement()
        steps += 1
    }

    private func stepButton(
        _ systemImage: String,
        label: String,
        enabled: Bool,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            Image(systemName: systemImage)
                .font(.system(size: glyph, weight: .semibold))
                .foregroundStyle(enabled ? Ledger.ink : Ledger.tertiary)
                .frame(width: Ledger.Metric.touchTarget, height: height)
                .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
        .disabled(!enabled)
        .accessibilityLabel(label)
        .accessibilityIdentifier("stepper.\(systemImage)")
    }
}

/// The typed value of a `LedgerStepper`: the number in a decimal field, the
/// unit after it. A tap anywhere between minus and plus selects the whole
/// number: a right-aligned number a digit wide leaves next to no room to put
/// the cursor behind it. The field follows the stepper while it is not being
/// edited, and its buttons always, and commits every positive amount as it is
/// typed: the decimal pad has no return key, and tapping the log or save button
/// beside it does not end editing first, so a commit on leaving the field came
/// after the action.
private struct LedgerStepperField: View {
    let entry: LedgerStepperEntry
    /// Counts the taps on minus and plus.
    let steps: Int
    let accessibilityLabel: String

    @State private var text = ""
    @FocusState private var isFocused: Bool
    @ScaledMetric(relativeTo: .subheadline) private var maxFieldWidth: CGFloat = 72

    var body: some View {
        HStack(spacing: 4) {
            TextField("", text: $text)
                .keyboardType(.decimalPad)
                .multilineTextAlignment(.trailing)
                .ledgerType(.stepper)
                .foregroundStyle(Ledger.ink)
                .focused($isFocused)
                .frame(minWidth: 24, maxWidth: maxFieldWidth)
                .accessibilityLabel(accessibilityLabel)
            if !entry.suffix.isEmpty {
                Text(entry.suffix)
                    .ledgerType(.stepper)
                    .foregroundStyle(Ledger.ink)
                    .fixedSize()
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
        }
        .padding(.horizontal, 2)
        .frame(maxHeight: .infinity)
        .background {
            Color.clear
                .contentShape(Rectangle())
                .onTapGesture {
                    if isFocused {
                        selectNumber()
                    } else {
                        isFocused = true
                    }
                }
                .accessibilityHidden(true)
        }
        .onAppear { text = entry.number }
        .onChange(of: entry.number) { _, number in
            // Rewriting the field mid-typing would fight the cursor.
            if !isFocused { text = number }
        }
        .onChange(of: steps) { text = entry.number }
        .onChange(of: text) { _, typed in
            guard isFocused, typed != entry.number else { return }
            if let amount = Double.parseUserInput(typed), amount > 0 {
                entry.onCommit(amount)
            }
        }
        .onChange(of: isFocused) { _, focused in
            if focused {
                selectNumber()
            } else {
                text = entry.number
            }
        }
    }

    /// Runs after the current event: the tap that focuses the field places the
    /// cursor too, and would undo a selection made before it.
    private func selectNumber() {
        Task { @MainActor in
            UIApplication.shared.sendAction(#selector(UIResponder.selectAll(_:)), to: nil, from: nil, for: nil)
        }
    }
}

// MARK: - Segmented range

/// 36 high, 1.5 ink outline, radius 10; the selected segment is solid ink.
/// Mono 13 for short fixed figures such as 7d / 30d / 90d; with
/// `isNumeric: false` the labels are words in Geist 13 and the segments share
/// the width the control is given.
struct LedgerSegmentedRange<Value: Hashable>: View {
    @Binding var selection: Value
    let options: [Value]
    let label: (Value) -> String
    var accessibilityLabel: String?
    var isNumeric = true
    /// A segment that cannot be picked right now draws in the tertiary colour.
    var isEnabled: (Value) -> Bool = { _ in true }
    /// A word among figures (Fasting's "Custom") is set in Geist.
    var isWord: (Value) -> Bool = { _ in false }
    /// An answer rather than a range: as wide as it is given, a full touch
    /// target high, figures included.
    var isAnswer = false
    /// Read by VoiceOver instead of a label that says too little.
    var spokenLabel: ((Value) -> String)?

    @ScaledMetric(relativeTo: .footnote) private var height: CGFloat = Ledger.Metric.rangeHeight
    @ScaledMetric(relativeTo: .footnote) private var answerHeight: CGFloat = Ledger.Metric.touchTarget
    @ScaledMetric(relativeTo: .footnote) private var segmentWidth: CGFloat = 48

    private var isFixed: Bool {
        isNumeric && !isAnswer
    }

    var body: some View {
        HStack(spacing: 0) {
            ForEach(options, id: \.self) { option in
                segment(option)
            }
        }
        .frame(height: isAnswer ? answerHeight : height)
        .clipShape(RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous)
                .strokeBorder(Ledger.ink, lineWidth: Ledger.Metric.rule)
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(accessibilityLabel ?? "")
    }

    private func segment(_ option: Value) -> some View {
        let isSelected = option == selection
        let enabled = isEnabled(option)
        return Button {
            selection = option
        } label: {
            Text(label(option))
                .ledgerType(segmentType(isSelected: isSelected, isFigure: isNumeric && !isWord(option)))
                .foregroundStyle(isSelected ? Ledger.onInk : (enabled ? Ledger.ink : Ledger.tertiary))
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                .padding(.horizontal, isFixed ? 8 : 0)
                .frame(
                    minWidth: isFixed ? segmentWidth + 8 : (isAnswer ? nil : segmentWidth),
                    maxWidth: isFixed ? nil : .infinity,
                    maxHeight: .infinity
                )
                .padding(.horizontal, isFixed || isAnswer ? 0 : 10)
                .background(isSelected ? Ledger.ink : Ledger.ground)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!enabled)
        .accessibilityLabel(spokenLabel?(option) ?? label(option))
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    private func segmentType(isSelected: Bool, isFigure: Bool) -> LedgerType {
        if isFigure {
            return isSelected ? .metaLargeStrong : .metaLarge
        }
        return isSelected ? .labelStrong : .labelMedium
    }
}

// MARK: - Underline tabs

/// Text tabs with a 2-point ink underline on the selected one, on a hairline
/// baseline. For in-screen sections; scrolls sideways when the labels do not
/// fit.
struct LedgerUnderlineTabs<Value: Hashable>: View {
    @Binding var selection: Value
    let tabs: [Value]
    let label: (Value) -> String

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @ScaledMetric(relativeTo: .subheadline) private var height: CGFloat = 40

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 22) {
                ForEach(tabs, id: \.self) { tab in
                    tabButton(tab)
                }
            }
        }
        .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(alignment: .bottom) {
            Rectangle()
                .fill(Ledger.hairline)
                .frame(height: Ledger.Metric.hairline)
        }
    }

    private func tabButton(_ tab: Value) -> some View {
        let isSelected = tab == selection
        return Button {
            withAnimation(reduceMotion ? nil : .snappy(duration: 0.2)) {
                selection = tab
            }
        } label: {
            ZStack {
                // Reserves the selected weight's width so the row never shifts.
                Text(label(tab))
                    .ledgerType(.tabSelected)
                    .hidden()
                Text(label(tab))
                    .ledgerType(isSelected ? .tabSelected : .tab)
                    .foregroundStyle(isSelected ? Ledger.ink : Ledger.secondary)
            }
            .lineLimit(1)
            .frame(minHeight: height)
            .overlay(alignment: .bottom) {
                if isSelected {
                    Rectangle()
                        .fill(Ledger.ink)
                        .frame(height: 2)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}
