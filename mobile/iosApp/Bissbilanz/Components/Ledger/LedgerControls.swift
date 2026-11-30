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
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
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

/// The outlined field: 48 high, 1.5 ink outline, radius 10, optional leading
/// icon, 16 text. `.small` control size makes it 36 high for inline use.
struct LedgerFieldStyle: TextFieldStyle {
    var systemImage: String?

    func _body(configuration: TextField<Self._Label>) -> some View {
        LedgerFieldChrome(systemImage: systemImage) {
            configuration
        }
    }
}

extension TextFieldStyle where Self == LedgerFieldStyle {
    static var ledgerOutlined: LedgerFieldStyle {
        LedgerFieldStyle()
    }

    static var ledgerSearch: LedgerFieldStyle {
        LedgerFieldStyle(systemImage: "magnifyingglass")
    }
}

/// The chrome of an outlined field, usable around any input.
struct LedgerFieldChrome<Content: View>: View {
    var systemImage: String?
    @ViewBuilder let content: Content

    @Environment(\.controlSize) private var controlSize
    @ScaledMetric(relativeTo: .body) private var height: CGFloat = Ledger.Metric.fieldHeight
    @ScaledMetric(relativeTo: .body) private var smallHeight: CGFloat = 36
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
                .strokeBorder(Ledger.ink, lineWidth: Ledger.Metric.rule)
        }
    }
}

// MARK: - Stepper

/// Outlined stepper: 44-wide minus and plus around a mono value. Sits
/// directly beside the primary action it adjusts. VoiceOver treats it as one
/// adjustable element.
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

    @ScaledMetric(relativeTo: .subheadline) private var valueWidth: CGFloat = 64
    @ScaledMetric(relativeTo: .body) private var glyph: CGFloat = 16

    private var radius: CGFloat {
        height >= Ledger.Metric.largeControlHeight ? Ledger.Radius.large : Ledger.Radius.control
    }

    var body: some View {
        HStack(spacing: 0) {
            stepButton("minus", enabled: canDecrement, action: onDecrement)
            Text(value)
                .ledgerType(.stepper)
                .foregroundStyle(Ledger.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .frame(minWidth: valueWidth)
                .contentTransition(.numericText())
            stepButton("plus", enabled: canIncrement, action: onIncrement)
        }
        .frame(height: height)
        .background(Ledger.ground, in: RoundedRectangle(cornerRadius: radius, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: radius, style: .continuous)
                .strokeBorder(Ledger.ink, lineWidth: Ledger.Metric.rule)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accessibilityLabel)
        .accessibilityValue(accessibilityValue ?? value)
        .accessibilityAdjustableAction { direction in
            switch direction {
            case .increment: if canIncrement { onIncrement() }
            case .decrement: if canDecrement { onDecrement() }
            @unknown default: break
            }
        }
    }

    private func stepButton(_ systemImage: String, enabled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: systemImage)
                .font(.system(size: glyph, weight: .semibold))
                .foregroundStyle(enabled ? Ledger.ink : Ledger.tertiary)
                .frame(width: Ledger.Metric.touchTarget, height: height)
                .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
        .disabled(!enabled)
    }
}

// MARK: - Segmented range

/// 36 high, 1.5 ink outline, radius 10, mono 13; the selected segment is
/// solid ink. For short fixed labels such as 7d / 30d / 90d.
struct LedgerSegmentedRange<Value: Hashable>: View {
    @Binding var selection: Value
    let options: [Value]
    let label: (Value) -> String
    var accessibilityLabel: String?

    @ScaledMetric(relativeTo: .footnote) private var height: CGFloat = Ledger.Metric.rangeHeight
    @ScaledMetric(relativeTo: .footnote) private var segmentWidth: CGFloat = 48

    var body: some View {
        HStack(spacing: 0) {
            ForEach(options, id: \.self) { option in
                segment(option)
            }
        }
        .frame(height: height)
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
        return Button {
            selection = option
        } label: {
            Text(label(option))
                .ledgerType(isSelected ? .metaLargeStrong : .metaLarge)
                .foregroundStyle(isSelected ? Ledger.onInk : Ledger.ink)
                .lineLimit(1)
                .frame(minWidth: segmentWidth, maxHeight: .infinity)
                .padding(.horizontal, 4)
                .background(isSelected ? Ledger.ink : Ledger.ground)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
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
