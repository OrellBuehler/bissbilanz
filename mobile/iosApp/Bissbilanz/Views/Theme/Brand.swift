import SwiftUI
import UIKit

extension Color {
    init(hex: UInt32) {
        self.init(
            .sRGB,
            red: Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >> 8) & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255,
            opacity: 1
        )
    }

    static func adaptive(light: UInt32, dark: UInt32, lightHigh: UInt32? = nil, darkHigh: UInt32? = nil) -> Color {
        Color(uiColor: .ledger(light: light, dark: dark, lightHigh: lightHigh, darkHigh: darkHigh))
    }
}

extension Font {
    /// The app font at a system text style's size: Geist, scaling with Dynamic Type.
    static func brand(_ style: Font.TextStyle, weight: Font.Weight = .regular) -> Font {
        .ledger(style, weight: weight)
    }
}

/// The older token names, now pointing at the Ledger tokens so every screen
/// still using them picks up the redesign. New code reads `Ledger` directly.
enum Brand {
    static let accent = Ledger.accent
    static let onAccent = Ledger.onAccent
    static let success = Ledger.positive
    static let error = Ledger.destructive

    static let background = Ledger.ground
    static let surface = Ledger.ground
    static let surfaceMuted = Ledger.raised
    static let hairline = Ledger.hairline
    static let text = Ledger.ink
    static let textSecondary = Ledger.secondary

    enum Radius {
        static let card: CGFloat = Ledger.Radius.large
        static let control: CGFloat = Ledger.Radius.control
        static let tile: CGFloat = Ledger.Radius.control
        static let field: CGFloat = Ledger.Radius.control
    }

    enum Spacing {
        static let screen: CGFloat = Ledger.Metric.screenPadding
        static let section: CGFloat = Ledger.Metric.blockGap
        static let stack: CGFloat = Ledger.Metric.sectionGap
        static let card: CGFloat = 14
        static let compact: CGFloat = 12
        static let tight: CGFloat = 8
    }
}
