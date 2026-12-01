import SwiftUI

/// A group of content. In the Ledger language there are no cards: a group is
/// flat on the ground, set apart by whitespace and a hairline under it.
/// Shared by `InsightsView` and `MaintenanceView`.
struct CardView<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        content
            .frame(maxWidth: .infinity, alignment: .leading)
            .card()
    }
}

/// Formerly a filled, bordered, shadowed surface; now only the hairline that
/// closes a flat Ledger group. `radius` and `fill` are accepted for the call
/// sites that still pass them and ignored, except that a fill other than the
/// ground (a deliberate highlight) is kept, as a raised block.
struct CardSurface: ViewModifier {
    var radius: CGFloat
    var fill: Color

    func body(content: Content) -> some View {
        content
            .background {
                if fill != Brand.surface {
                    RoundedRectangle(cornerRadius: Ledger.Radius.large, style: .continuous)
                        .fill(fill)
                }
            }
            .ledgerDivider()
            .contentShape(Rectangle())
    }
}

extension View {
    /// The group chrome without padding, for content that manages its own insets.
    func cardSurface(radius: CGFloat = Brand.Radius.card, fill: Color = Brand.surface) -> some View {
        modifier(CardSurface(radius: radius, fill: fill))
    }

    /// Vertical breathing room plus the closing hairline of a flat group.
    /// Horizontal padding is gone: groups align with the screen's 24 margin.
    func card(
        padding: CGFloat = Brand.Spacing.card,
        radius: CGFloat = Brand.Radius.card,
        fill: Color = Brand.surface
    ) -> some View {
        self.padding(.vertical, min(padding, Brand.Spacing.card))
            .padding(.horizontal, fill != Brand.surface ? min(padding, Brand.Spacing.card) : 0)
            .cardSurface(radius: radius, fill: fill)
    }
}
