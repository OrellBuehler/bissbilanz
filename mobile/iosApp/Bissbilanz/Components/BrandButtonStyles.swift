import SwiftUI

/// Press feedback for tappable blocks that keep their own look: they dim.
struct PressableStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .opacity(configuration.isPressed ? 0.6 : 1)
    }
}

/// Full-width primary action: the Ledger primary button (solid ink, on-ink
/// text). `fill` and `foreground` are kept for older call sites and ignored.
struct PrimaryButtonStyle: ButtonStyle {
    var fill: Color = Ledger.ink
    var foreground: Color = Ledger.onInk

    func makeBody(configuration: Configuration) -> some View {
        LedgerButtonStyle(kind: .primary, fullWidth: true).makeBody(configuration: configuration)
            .controlSize(.large)
    }
}

/// Full-width secondary action: the Ledger outlined button.
struct SoftButtonStyle: ButtonStyle {
    var tint: Color = Ledger.ink

    func makeBody(configuration: Configuration) -> some View {
        LedgerButtonStyle(kind: .secondary, fullWidth: true).makeBody(configuration: configuration)
            .controlSize(.large)
    }
}

extension ButtonStyle where Self == PressableStyle {
    static var pressable: PressableStyle {
        PressableStyle()
    }
}

extension ButtonStyle where Self == PrimaryButtonStyle {
    static var brandPrimary: PrimaryButtonStyle {
        PrimaryButtonStyle()
    }
}

extension ButtonStyle where Self == SoftButtonStyle {
    static var brandSoft: SoftButtonStyle {
        SoftButtonStyle()
    }
}
