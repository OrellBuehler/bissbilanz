import SwiftUI

/// Ledger buttons. Primary is solid ink, secondary is a 1.5 ink outline,
/// tertiary is plain ink text, quiet is plain secondary text (dismiss actions
/// such as "Close"). A `role: .destructive` button draws in the destructive
/// colour as text or outline, never as a filled slab.
///
/// Height follows `controlSize`: `.small` 34, regular 44, `.large` 52 (the
/// bottom-bar size, with the larger radius).
struct LedgerButtonStyle: ButtonStyle {
    enum Kind {
        case primary
        case secondary
        case tertiary
        case quiet
    }

    var kind: Kind
    var fullWidth = false

    func makeBody(configuration: Configuration) -> some View {
        LedgerButtonBody(configuration: configuration, kind: kind, fullWidth: fullWidth)
    }
}

private struct LedgerButtonBody: View {
    let configuration: ButtonStyleConfiguration
    let kind: LedgerButtonStyle.Kind
    let fullWidth: Bool

    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.controlSize) private var controlSize

    private var isDestructive: Bool {
        configuration.role == .destructive
    }

    private var isLarge: Bool {
        controlSize == .large || controlSize == .extraLarge
    }

    private var isSmall: Bool {
        controlSize == .small || controlSize == .mini
    }

    private var height: CGFloat {
        if isLarge { return Ledger.Metric.largeControlHeight }
        if isSmall { return 34 }
        return Ledger.Metric.controlHeight
    }

    private var radius: CGFloat {
        isLarge ? Ledger.Radius.large : Ledger.Radius.control
    }

    private var type: LedgerType {
        if isLarge { return .buttonLarge }
        if isSmall { return .labelStrong }
        return kind == .quiet || kind == .tertiary ? .textButton : .button
    }

    private var foreground: Color {
        if isDestructive { return Ledger.destructive }
        switch kind {
        case .primary: return Ledger.onInk
        case .secondary, .tertiary: return Ledger.ink
        case .quiet: return Ledger.secondary
        }
    }

    private var horizontalPadding: CGFloat {
        switch kind {
        case .primary, .secondary: isSmall ? 12 : 16
        case .tertiary, .quiet: 4
        }
    }

    var body: some View {
        configuration.label
            .ledgerType(type)
            .lineLimit(2)
            .minimumScaleFactor(0.85)
            .multilineTextAlignment(.center)
            .foregroundStyle(foreground)
            .padding(.horizontal, horizontalPadding)
            .frame(maxWidth: fullWidth ? .infinity : nil, minHeight: height)
            .background { LedgerButtonBackground(kind: kind, isDestructive: isDestructive, radius: radius) }
            .contentShape(RoundedRectangle(cornerRadius: radius, style: .continuous))
            .opacity(isEnabled ? (configuration.isPressed ? 0.7 : 1) : 0.4)
    }
}

private struct LedgerButtonBackground: View {
    let kind: LedgerButtonStyle.Kind
    let isDestructive: Bool
    let radius: CGFloat

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
        switch kind {
        case .primary where !isDestructive:
            shape.fill(Ledger.ink)
        case .primary, .secondary:
            shape.strokeBorder(isDestructive ? Ledger.destructive : Ledger.ink, lineWidth: Ledger.Metric.rule)
        case .tertiary, .quiet:
            Color.clear
        }
    }
}

extension ButtonStyle where Self == LedgerButtonStyle {
    /// Solid ink, sized to its label.
    static var ledgerPrimary: LedgerButtonStyle {
        LedgerButtonStyle(kind: .primary)
    }

    /// 1.5 ink outline, sized to its label.
    static var ledgerSecondary: LedgerButtonStyle {
        LedgerButtonStyle(kind: .secondary)
    }

    /// Plain ink text ("Edit").
    static var ledgerTertiary: LedgerButtonStyle {
        LedgerButtonStyle(kind: .tertiary)
    }

    /// Plain secondary text, for dismiss actions ("Close").
    static var ledgerQuiet: LedgerButtonStyle {
        LedgerButtonStyle(kind: .quiet)
    }

    /// Solid ink across the full width — bottom bars and form actions.
    static var ledgerPrimaryWide: LedgerButtonStyle {
        LedgerButtonStyle(kind: .primary, fullWidth: true)
    }

    /// Outlined across the full width.
    static var ledgerSecondaryWide: LedgerButtonStyle {
        LedgerButtonStyle(kind: .secondary, fullWidth: true)
    }
}

/// A tappable row or block that keeps its own look and only dims while pressed.
struct LedgerPressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .contentShape(Rectangle())
            .opacity(configuration.isPressed ? 0.55 : 1)
    }
}

extension ButtonStyle where Self == LedgerPressStyle {
    static var ledgerPress: LedgerPressStyle {
        LedgerPressStyle()
    }
}

/// 44 × 44 icon-only button for screen headers (previous/next day, favourite,
/// overflow). Always carries a spoken label.
struct LedgerIconButton: View {
    let systemImage: String
    let accessibilityLabel: String
    var tint: Color = Ledger.ink
    let action: () -> Void

    init(
        systemImage: String,
        accessibilityLabel: String,
        tint: Color = Ledger.ink,
        action: @escaping () -> Void
    ) {
        self.systemImage = systemImage
        self.accessibilityLabel = accessibilityLabel
        self.tint = tint
        self.action = action
    }

    var body: some View {
        Button(action: action) {
            LedgerIconGlyph(systemImage: systemImage, tint: tint)
        }
        .buttonStyle(.ledgerPress)
        .accessibilityLabel(accessibilityLabel)
    }
}

/// The glyph of a header icon button, for `Menu` and `NavigationLink` labels
/// that cannot be a `LedgerIconButton`.
struct LedgerIconGlyph: View {
    let systemImage: String
    var tint: Color = Ledger.ink

    @Environment(\.isEnabled) private var isEnabled
    @ScaledMetric(relativeTo: .body) private var glyph: CGFloat = 19

    var body: some View {
        Image(systemName: systemImage)
            .font(.system(size: glyph, weight: .medium))
            .foregroundStyle(isEnabled ? tint : Ledger.tertiary)
            .frame(minWidth: Ledger.Metric.touchTarget, minHeight: Ledger.Metric.touchTarget)
            .contentShape(Rectangle())
    }
}
