import Foundation

/// Canonical number formatting for macro/nutrient displays, consolidated out
/// of several near-identical ad-hoc implementations across the app and
/// widget extension (both compile `PhoneShared/`). Figures are never grouped
/// ("2001", not "2'001"); a fraction takes the decimal separator of the app's
/// language ("17,5" in German, `DateFormatting.numberLocale`).
enum MacroFormat {
    /// Whole number when the value has no fractional part (and stays under
    /// 10,000), otherwise one decimal place. Mirrors the original rule from
    /// `NutrientRow.formattedValue`.
    static func nutrient(_ value: Double, locale: Locale = DateFormatting.numberLocale) -> String {
        if value == value.rounded(), value < 10000 {
            return "\(Int(value))"
        }
        return decimal(String(format: "%.1f", value), locale: locale)
    }

    /// Rounds to the nearest whole number — used for calorie (and other
    /// bare-integer macro) displays.
    static func kcal(_ value: Double) -> String {
        "\(Int(value.rounded()))"
    }

    /// One decimal place with a "kg" suffix. Pass `signed: true` to force a
    /// leading sign on positive values (e.g. weight deltas).
    static func kg(_ value: Double, signed: Bool = false, locale: Locale = DateFormatting.numberLocale) -> String {
        decimal(signed ? String(format: "%+.1f kg", value) : String(format: "%.1f kg", value), locale: locale)
    }

    /// Whole-number percent with a trailing "%". `value` is expected to
    /// already be on a 0-100 scale.
    static func percent(_ value: Double) -> String {
        "\(Int(value))%"
    }

    /// A serving multiplier: whole numbers bare, fractions to as many places
    /// as they need. The old "%.2g" kept only two significant digits, which
    /// was fine while multipliers moved in quarters but rendered 12.5x as
    /// "12" once arbitrary ones became possible.
    static func servings(_ value: Double, locale: Locale = DateFormatting.numberLocale) -> String {
        value == value.rounded() ? "\(Int(value))" : decimal(String(format: "%g", value), locale: locale)
    }

    /// `value` to `digits` decimal places ("76.8" / "76,8").
    static func fixed(_ value: Double, digits: Int, locale: Locale = DateFormatting.numberLocale) -> String {
        decimal(String(format: "%.\(digits)f", value), locale: locale)
    }

    /// A stored value for an input field: every digit it has, whole numbers
    /// bare, with the decimal separator of the app's language (the fields read
    /// either separator back).
    static func editable(_ value: Double, locale: Locale = DateFormatting.numberLocale) -> String {
        decimal(value == value.rounded() ? String(Int(value)) : String(value), locale: locale)
    }

    static func grams(_ value: Double, locale: Locale = DateFormatting.numberLocale) -> String {
        editable(abs(value) < 10 ? (value * 10).rounded() / 10 : value.rounded(), locale: locale)
    }

    /// `text`, formatted with a point, with the locale's decimal separator.
    private static func decimal(_ text: String, locale: Locale) -> String {
        let separator = locale.decimalSeparator ?? "."
        return separator == "." ? text : text.replacingOccurrences(of: ".", with: separator)
    }
}
