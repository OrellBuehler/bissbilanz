import SwiftUI
#if os(iOS)
import UIKit
#endif

/// One Ledger colour: its light and dark value, with optional variants for
/// Increase Contrast. The hex values live here and nowhere else.
struct LedgerTone: Sendable {
    let light: UInt32
    let dark: UInt32
    var lightHigh: UInt32?
    var darkHigh: UInt32?
}

/// The Ledger palette. Compiled into the app, its widgets, the Apple Watch app
/// and its complications (`Shared/`), so every surface draws from these values.
enum LedgerPalette {
    static let ground = LedgerTone(light: 0xFFFFFF, dark: 0x0C0E11)
    static let ink = LedgerTone(light: 0x0E1116, dark: 0xF2F4F6)
    static let onInk = LedgerTone(light: 0xFFFFFF, dark: 0x0C0E11)
    static let secondary = LedgerTone(light: 0x5B6470, dark: 0x9BA4AF, lightHigh: 0x3E4650, darkHigh: 0xC2C9D1)
    static let tertiary = LedgerTone(light: 0x9AA2AC, dark: 0x5D6672, lightHigh: 0x6B737D, darkHigh: 0x8A939E)
    static let hairline = LedgerTone(light: 0xE6E9ED, dark: 0x252A31, lightHigh: 0xA9B0B8, darkHigh: 0x535B66)
    static let rule = LedgerTone(light: 0x0E1116, dark: 0x717A86, lightHigh: 0x0E1116, darkHigh: 0xF2F4F6)
    static let raised = LedgerTone(light: 0xF3F5F7, dark: 0x171B20)
    static let accent = LedgerTone(light: 0x1D4ED8, dark: 0x7CA8FF)
    static let onAccent = LedgerTone(light: 0xFFFFFF, dark: 0x0C0E11)
    static let protein = LedgerTone(light: 0xDC2626, dark: 0xF87171)
    static let carbs = LedgerTone(light: 0xEA580C, dark: 0xFB923C)
    static let fat = LedgerTone(light: 0xEAB308, dark: 0xFACC15)
    static let fiber = LedgerTone(light: 0x16A34A, dark: 0x4ADE80)
    static let positive = LedgerTone(light: 0x15803D, dark: 0x4ADE80)
    static let positiveBand = LedgerTone(light: 0xBBF7D0, dark: 0x14532D)
    static let warning = LedgerTone(light: 0xB45309, dark: 0xFBBF24)
    static let destructive = LedgerTone(light: 0xDC2626, dark: 0xF87171)
    static let water = LedgerTone(light: 0x0891B2, dark: 0x22D3EE)
    static let activity = LedgerTone(light: 0x7C3AED, dark: 0xA78BFA)
    static let fasting = LedgerTone(light: 0x4F46E5, dark: 0x818CF8)
}

/// The Ledger design language: the one token source for colour, type, radii and
/// spacing. On iOS (the app and its widgets) the colours follow the trait
/// collection, and with it the System/Light/Dark override from `AppTheme` and
/// the light and dark renders of a widget. The watch is always dark, on true
/// black. Screens read colours and text styles from here; no hex values or font
/// sizes in views.
enum Ledger {
    // MARK: - Colour

    /// Screen, bars and sheets. True black on the watch, the ground a watch
    /// expects for battery and burn-in.
    #if os(watchOS)
    static let ground = Color.black
    #else
    static let ground = color(LedgerPalette.ground)
    #endif
    /// Primary text, strong rules, solid buttons.
    static let ink = color(LedgerPalette.ink)
    /// Text and icons on a solid ink button.
    static let onInk = color(LedgerPalette.onInk)
    static let secondary = color(LedgerPalette.secondary)
    /// Disabled text and tertiary icons.
    static let tertiary = color(LedgerPalette.tertiary)
    /// Row dividers, bar tracks, the tab bar's top border.
    static let hairline = color(LedgerPalette.hairline)
    /// The rule on a section header.
    static let rule = color(LedgerPalette.rule)
    /// The one filled surface: the expanded row, and a text field that needs a fill.
    static let raised = color(LedgerPalette.raised)
    /// The calorie figure, "add" affordances and links.
    static let accent = color(LedgerPalette.accent)
    /// Text on an accent fill.
    static let onAccent = color(LedgerPalette.onAccent)
    static let protein = color(LedgerPalette.protein)
    static let carbs = color(LedgerPalette.carbs)
    static let fat = color(LedgerPalette.fat)
    static let fiber = color(LedgerPalette.fiber)
    static let positive = color(LedgerPalette.positive)
    /// The "good" zone of a scale bar.
    static let positiveBand = color(LedgerPalette.positiveBand)
    static let warning = color(LedgerPalette.warning)
    static let destructive = color(LedgerPalette.destructive)
    /// Thin-bar tints for the non-macro day metrics (water, activity, fasting).
    static let water = color(LedgerPalette.water)
    static let activity = color(LedgerPalette.activity)
    static let fasting = color(LedgerPalette.fasting)

    /// The official Nutri-Score letter colours, A to E, the same in both
    /// appearances (they are a public scale, not part of the palette).
    static let nutriScore: [Color] = ([0x038141, 0x85BB2F, 0xFECB02, 0xEE8100, 0xE63E11] as [UInt32]).map(Color.init(hex:))
    /// The NOVA group colours, 1 to 4, as Open Food Facts draws them.
    static let nova: [Color] = ([0x038141, 0xFECB02, 0xEE8100, 0xE63E11] as [UInt32]).map(Color.init(hex:))
    /// Readable text on each Nutri-Score colour: light ink on the light ones.
    static let onNutriScore: [Color] = ([0xFFFFFF, 0x0E1116, 0x0E1116, 0x0E1116, 0xFFFFFF] as [UInt32]).map(Color.init(hex:))
    /// Readable text on each NOVA colour.
    static let onNova: [Color] = ([0xFFFFFF, 0x0E1116, 0x0E1116, 0xFFFFFF] as [UInt32]).map(Color.init(hex:))

    /// A palette entry as a SwiftUI colour: trait-following on iOS, the dark
    /// value on the always-dark watch.
    static func color(_ tone: LedgerTone) -> Color {
        #if os(iOS)
        Color(uiColor: .ledger(tone))
        #else
        Color(hex: tone.dark)
        #endif
    }

    // MARK: - Layout

    enum Metric {
        /// Horizontal screen padding.
        static let screenPadding: CGFloat = 24
        /// Vertical gap between blocks of a screen.
        static let blockGap: CGFloat = 20
        /// Gap between ledger sections (meals, nutrient groups).
        static let sectionGap: CGFloat = 18
        /// Dense ledger rows (dashboard meals).
        static let rowHeight: CGFloat = 40
        /// Detail ledgers (nutrient groups).
        static let detailRowHeight: CGFloat = 38
        /// Insights ledgers.
        static let compactRowHeight: CGFloat = 36
        /// Two-line picker rows (log food).
        static let pickerRowHeight: CGFloat = 60
        /// Form and settings rows (a label with its value or control).
        static let formRowHeight: CGFloat = 48
        static let touchTarget: CGFloat = 44
        static let controlHeight: CGFloat = 44
        static let largeControlHeight: CGFloat = 52
        static let fieldHeight: CGFloat = 48
        static let rangeHeight: CGFloat = 36
        /// Outline of controls and the rule under a section header.
        static let rule: CGFloat = 1.5
        /// Row dividers and bar tracks.
        static let hairline: CGFloat = 1
        /// How far the expanded row bleeds past the list edges.
        static let expandedBleed: CGFloat = 16
    }

    enum Radius {
        /// Fields, steppers, small buttons, the segmented range.
        static let control: CGFloat = 10
        /// Bottom-bar buttons and the raised expanded row.
        static let large: CGFloat = 12
        /// Progress bars.
        static let bar: CGFloat = 3
        /// Split-bar segments and thin bars.
        static let segment: CGFloat = 2
    }

    // MARK: - Type

    /// The bundled faces (`Shared/Fonts`, registered through `UIAppFonts` in
    /// each target's Info.plist).
    enum Face: String, Sendable {
        case regular = "Geist-Regular"
        case medium = "Geist-Medium"
        case semibold = "Geist-SemiBold"
        case bold = "Geist-Bold"
        case monoRegular = "GeistMono-Regular"
        case monoMedium = "GeistMono-Medium"
        case monoSemibold = "GeistMono-SemiBold"

        static func sans(_ weight: Font.Weight) -> Face {
            switch weight {
            case .medium: .medium
            case .semibold: .semibold
            case .bold, .heavy, .black: .bold
            default: .regular
            }
        }

        static func mono(_ weight: Font.Weight) -> Face {
            switch weight {
            case .medium: .monoMedium
            case .semibold, .bold, .heavy, .black: .monoSemibold
            default: .monoRegular
            }
        }
    }
}

/// One entry of the Ledger type scale: face, size at the default text size,
/// tracking, and the system text style it scales with under Dynamic Type.
struct LedgerType {
    let face: Ledger.Face
    let size: CGFloat
    var tracking: CGFloat = 0
    let relativeTo: Font.TextStyle
    var uppercase = false

    var font: Font {
        .custom(face.rawValue, size: size, relativeTo: relativeTo)
    }

    /// The headline number of a screen (kcal left).
    static var hero: LedgerType { LedgerType(face: .monoMedium, size: 92, tracking: -5, relativeTo: .largeTitle) }
    /// The headline number of a detail screen.
    static var display: LedgerType { LedgerType(face: .monoMedium, size: 72, tracking: -4, relativeTo: .largeTitle) }
    /// Section headline numbers (insights).
    static var figure: LedgerType { LedgerType(face: .monoMedium, size: 44, tracking: -2, relativeTo: .largeTitle) }
    /// Entity name on a detail screen.
    static var titleLarge: LedgerType { LedgerType(face: .semibold, size: 30, tracking: -0.8, relativeTo: .title) }
    /// Screen title.
    static var title: LedgerType { LedgerType(face: .semibold, size: 22, tracking: -0.4, relativeTo: .title2) }
    /// Unit or label beside a hero/display number ("kcal left").
    static var unit: LedgerType { LedgerType(face: .medium, size: 17, relativeTo: .headline) }
    /// Macro column values.
    static var value: LedgerType { LedgerType(face: .monoMedium, size: 20, tracking: -0.5, relativeTo: .title3) }
    /// The calorie figure of the expanded log row.
    static var valueLarge: LedgerType { LedgerType(face: .monoMedium, size: 22, relativeTo: .title2) }
    /// The 12 secondary suffix after a value ("/150", " g").
    static var valueSuffix: LedgerType { LedgerType(face: .monoRegular, size: 12, relativeTo: .caption) }
    /// Row labels in pickers and lists.
    static var body: LedgerType { LedgerType(face: .regular, size: 16, relativeTo: .body) }
    static var bodyStrong: LedgerType { LedgerType(face: .semibold, size: 16, relativeTo: .body) }
    /// Row labels in dense ledgers.
    static var bodyDense: LedgerType { LedgerType(face: .regular, size: 15, relativeTo: .subheadline) }
    /// Right-aligned numbers in dense rows.
    static var rowValue: LedgerType { LedgerType(face: .monoRegular, size: 14, relativeTo: .subheadline) }
    /// Section totals.
    static var rowValueStrong: LedgerType { LedgerType(face: .monoSemibold, size: 14, relativeTo: .subheadline) }
    /// Right-aligned numbers in picker rows.
    static var rowValueLarge: LedgerType { LedgerType(face: .monoRegular, size: 15, relativeTo: .subheadline) }
    /// Captions, bar legends.
    static var label: LedgerType { LedgerType(face: .regular, size: 13, relativeTo: .footnote) }
    static var labelMedium: LedgerType { LedgerType(face: .medium, size: 13, relativeTo: .footnote) }
    static var labelStrong: LedgerType { LedgerType(face: .semibold, size: 13, relativeTo: .footnote) }
    /// Macro column labels.
    static var caption: LedgerType { LedgerType(face: .regular, size: 12, relativeTo: .caption) }
    static var captionStrong: LedgerType { LedgerType(face: .semibold, size: 12, relativeTo: .caption) }
    /// "P 34 · C 0 · F 2" lines, scale tick labels.
    static var meta: LedgerType { LedgerType(face: .monoRegular, size: 12, relativeTo: .caption) }
    /// Mono 13: segmented range, mono figures inside captions.
    static var metaLarge: LedgerType { LedgerType(face: .monoRegular, size: 13, relativeTo: .footnote) }
    static var metaLargeStrong: LedgerType { LedgerType(face: .monoSemibold, size: 13, relativeTo: .footnote) }
    /// Section headers and the line above a screen title.
    static var eyebrow: LedgerType {
        LedgerType(face: .semibold, size: 12, tracking: 1.2, relativeTo: .caption, uppercase: true)
    }

    /// Text buttons in a header ("Close", "Edit").
    static var textButton: LedgerType { LedgerType(face: .medium, size: 15, relativeTo: .subheadline) }
    /// Inline primary/secondary buttons.
    static var button: LedgerType { LedgerType(face: .semibold, size: 15, relativeTo: .subheadline) }
    /// Bottom-bar buttons.
    static var buttonLarge: LedgerType { LedgerType(face: .semibold, size: 16, relativeTo: .body) }
    /// Underline tabs.
    static var tab: LedgerType { LedgerType(face: .medium, size: 14, relativeTo: .subheadline) }
    static var tabSelected: LedgerType { LedgerType(face: .semibold, size: 14, relativeTo: .subheadline) }
    /// Stepper value.
    static var stepper: LedgerType { LedgerType(face: .monoMedium, size: 15, relativeTo: .subheadline) }
}

extension View {
    /// Font, tracking and case of a Ledger text style.
    func ledgerType(_ type: LedgerType) -> some View {
        font(type.font)
            .tracking(type.tracking)
            .textCase(type.uppercase ? .uppercase : nil)
    }
}

extension Font {
    /// Geist at an explicit size, scaling with `style` under Dynamic Type.
    static func geist(_ size: CGFloat, weight: Font.Weight = .regular, relativeTo style: Font.TextStyle = .body) -> Font {
        .custom(Ledger.Face.sans(weight).rawValue, size: size, relativeTo: style)
    }

    /// Geist Mono at an explicit size — every numeric value.
    static func geistMono(
        _ size: CGFloat,
        weight: Font.Weight = .regular,
        relativeTo style: Font.TextStyle = .body
    ) -> Font {
        .custom(Ledger.Face.mono(weight).rawValue, size: size, relativeTo: style)
    }

    /// Geist at the size and default weight of a system text style. What the
    /// app's system text-style call sites resolve to.
    static func ledger(_ style: Font.TextStyle, weight: Font.Weight? = nil) -> Font {
        let metrics = style.ledgerMetrics
        return geist(metrics.size, weight: weight ?? metrics.weight, relativeTo: style)
    }

    /// Geist Mono at the size of a system text style, for numbers in text.
    static func ledgerMono(_ style: Font.TextStyle, weight: Font.Weight? = nil) -> Font {
        let metrics = style.ledgerMetrics
        return geistMono(metrics.size, weight: weight ?? metrics.weight, relativeTo: style)
    }
}

extension Font.TextStyle {
    /// Default-size point size and weight of each system text style.
    var ledgerMetrics: (size: CGFloat, weight: Font.Weight) {
        switch self {
        case .largeTitle: (34, .semibold)
        case .title: (28, .semibold)
        case .title2: (22, .semibold)
        case .title3: (20, .semibold)
        case .headline: (17, .semibold)
        case .body: (16, .regular)
        case .callout: (16, .regular)
        case .subheadline: (15, .regular)
        case .footnote: (13, .regular)
        case .caption: (12, .regular)
        case .caption2: (11, .regular)
        default: (16, .regular)
        }
    }
}

extension Color {
    /// A fixed sRGB colour from a 0xRRGGBB value.
    init(hex: UInt32) {
        self.init(
            .sRGB,
            red: Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >> 8) & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255,
            opacity: 1
        )
    }
}

// MARK: - UIKit (iOS)

#if os(iOS)
extension Ledger {
    /// The same tokens as `UIColor`, for the UIKit appearance proxies.
    enum UI {
        static var ground: UIColor { .ledger(LedgerPalette.ground) }
        static var ink: UIColor { .ledger(LedgerPalette.ink) }
        static var onInk: UIColor { .ledger(LedgerPalette.onInk) }
        static var secondary: UIColor { .ledger(LedgerPalette.secondary) }
        static var tertiary: UIColor { .ledger(LedgerPalette.tertiary) }
        static var hairline: UIColor { .ledger(LedgerPalette.hairline) }
        static var rule: UIColor { .ledger(LedgerPalette.rule) }
        static var raised: UIColor { .ledger(LedgerPalette.raised) }
        static var accent: UIColor { .ledger(LedgerPalette.accent) }
        static var onAccent: UIColor { .ledger(LedgerPalette.onAccent) }
        static var protein: UIColor { .ledger(LedgerPalette.protein) }
        static var carbs: UIColor { .ledger(LedgerPalette.carbs) }
        static var fat: UIColor { .ledger(LedgerPalette.fat) }
        static var fiber: UIColor { .ledger(LedgerPalette.fiber) }
        static var positive: UIColor { .ledger(LedgerPalette.positive) }
        static var positiveBand: UIColor { .ledger(LedgerPalette.positiveBand) }
        static var warning: UIColor { .ledger(LedgerPalette.warning) }
        static var destructive: UIColor { .ledger(LedgerPalette.destructive) }
        static var water: UIColor { .ledger(LedgerPalette.water) }
        static var activity: UIColor { .ledger(LedgerPalette.activity) }
        static var fasting: UIColor { .ledger(LedgerPalette.fasting) }
    }
}

extension LedgerType {
    var uiFont: UIFont {
        let base = UIFont(name: face.rawValue, size: size) ?? .systemFont(ofSize: size)
        return UIFontMetrics(forTextStyle: relativeTo.uiTextStyle).scaledFont(for: base)
    }
}

extension Font.TextStyle {
    var uiTextStyle: UIFont.TextStyle {
        switch self {
        case .largeTitle: .largeTitle
        case .title: .title1
        case .title2: .title2
        case .title3: .title3
        case .headline: .headline
        case .callout: .callout
        case .subheadline: .subheadline
        case .footnote: .footnote
        case .caption: .caption1
        case .caption2: .caption2
        default: .body
        }
    }
}

extension UIColor {
    /// A palette entry as a trait-following colour.
    static func ledger(_ tone: LedgerTone) -> UIColor {
        ledger(light: tone.light, dark: tone.dark, lightHigh: tone.lightHigh, darkHigh: tone.darkHigh)
    }

    /// A trait-following colour from light/dark hex values, with optional
    /// variants for Increase Contrast.
    static func ledger(light: UInt32, dark: UInt32, lightHigh: UInt32? = nil, darkHigh: UInt32? = nil) -> UIColor {
        UIColor { traits in
            let isHigh = traits.accessibilityContrast == .high
            let hex: UInt32 = if traits.userInterfaceStyle == .dark {
                isHigh ? (darkHigh ?? dark) : dark
            } else {
                isHigh ? (lightHigh ?? light) : light
            }
            return UIColor(
                red: CGFloat((hex >> 16) & 0xFF) / 255,
                green: CGFloat((hex >> 8) & 0xFF) / 255,
                blue: CGFloat(hex & 0xFF) / 255,
                alpha: 1
            )
        }
    }
}
#endif
