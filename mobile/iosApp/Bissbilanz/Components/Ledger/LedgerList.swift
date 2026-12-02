import SwiftUI
import TipKit

// Lists, sheets and navigation chrome in the Ledger look.

extension View {
    /// A plain `List` on the ground, for Ledger rows. The form rows inside it
    /// leave their hairline to the list's own separators.
    func ledgerList() -> some View {
        listStyle(.plain)
            .scrollContentBackground(.hidden)
            .background(Ledger.ground)
            .environment(\.ledgerRowDividers, false)
    }

    /// A row of a ledger `List`: 24 side insets like the screen, ground behind,
    /// a hairline separator across the content width; `top` and `bottom` add
    /// air around the row's own content.
    func ledgerListRow(top: CGFloat = 0, bottom: CGFloat = 0) -> some View {
        listRowInsets(EdgeInsets(
            top: top,
            leading: Ledger.Metric.screenPadding,
            bottom: bottom,
            trailing: Ledger.Metric.screenPadding
        ))
        .listRowBackground(Ledger.ground)
        .listRowSeparatorTint(Ledger.hairline)
        .alignmentGuide(.listRowSeparatorLeading) { _ in 0 }
        .alignmentGuide(.listRowSeparatorTrailing) { dimensions in
            dimensions[.trailing]
        }
    }

    /// A block of a ledger `List` that is not a row (screen header, figure,
    /// chart, section header, a note under a group): screen padding, no
    /// separator, `top` space above it.
    func ledgerBlockRow(top: CGFloat = 22, bottom: CGFloat = 0) -> some View {
        ledgerListRow(top: top, bottom: bottom)
            .listRowSeparator(.hidden)
    }

    /// The last row of a group in a ledger `List` draws no hairline below it:
    /// the next section's rule or the end of the screen closes the group.
    func ledgerGroupEnd(_ isLast: Bool = true) -> some View {
        listRowSeparator(isLast ? .hidden : .automatic, edges: .bottom)
    }

    /// A screen that can be a tab root and also be pushed (from Settings or
    /// the dashboard) or shown in a sheet: as a root it hides the navigation
    /// bar and draws a `LedgerScreenHeader` instead; pushed or presented it
    /// keeps the native bar, so the back button and the swipe back stay.
    /// `isRoot` is `!isPresented`, read outside the screen's own stack. The
    /// pushed title is inline, like every other pushed screen.
    func ledgerNavigationBar(isRoot: Bool) -> some View {
        toolbar(isRoot ? .hidden : .automatic, for: .navigationBar)
            .navigationBarTitleDisplayMode(.inline)
    }

    /// A pushed screen's header actions in the navigation bar, drawn as the
    /// Ledger header draws them: from iOS 26 without the glass capsule the
    /// bar would put around them.
    /// Double-gated like every iOS 26 API here: `#if compiler(>=6.2)` for the
    /// older SDK of the CodeQL build, `#available` at runtime.
    @ViewBuilder
    func ledgerToolbarActions<Actions: View>(@ViewBuilder _ actions: () -> Actions) -> some View {
        let content = actions()
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    HStack(spacing: 0) { content }.fixedSize()
                }
                .sharedBackgroundVisibility(.hidden)
            }
        } else {
            toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    HStack(spacing: 0) { content }.fixedSize()
                }
            }
        }
        #else
        toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                HStack(spacing: 0) { content }.fixedSize()
            }
        }
        #endif
    }

    /// Leading and trailing navigation bar actions (Cancel, Use photo), drawn
    /// as the Ledger header draws them, without the glass capsules.
    @ViewBuilder
    func ledgerToolbarItems<Leading: View, Trailing: View>(
        @ViewBuilder leading: () -> Leading,
        @ViewBuilder trailing: () -> Trailing
    ) -> some View {
        let start = leading()
        let end = trailing()
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    HStack(spacing: 0) { start }.fixedSize()
                }
                .sharedBackgroundVisibility(.hidden)
                ToolbarItem(placement: .topBarTrailing) {
                    HStack(spacing: 0) { end }.fixedSize()
                }
                .sharedBackgroundVisibility(.hidden)
            }
        } else {
            toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    HStack(spacing: 0) { start }.fixedSize()
                }
                ToolbarItem(placement: .topBarTrailing) {
                    HStack(spacing: 0) { end }.fixedSize()
                }
            }
        }
        #else
        toolbar {
            ToolbarItem(placement: .topBarLeading) {
                HStack(spacing: 0) { start }.fixedSize()
            }
            ToolbarItem(placement: .topBarTrailing) {
                HStack(spacing: 0) { end }.fixedSize()
            }
        }
        #endif
    }

    /// The root of every sheet and full-screen cover. Styles set at the app
    /// root (toggle, progress, font, tint) do not reach a presentation, so
    /// each one sets them again, on the ground.
    func ledgerSheet() -> some View {
        ledgerTheme()
            .presentationBackground(Ledger.ground)
    }

    /// TipKit tips on the raised fill with the large radius and ink actions,
    /// the one filled block on a ledger screen.
    func ledgerTip() -> some View {
        tipBackground(Ledger.raised)
            .tipCornerRadius(Ledger.Radius.large)
            .tint(Ledger.ink)
    }
}

private struct LedgerRowDividersKey: EnvironmentKey {
    static let defaultValue = true
}

extension EnvironmentValues {
    /// Whether the Ledger form rows draw their own hairline. Off inside a
    /// `ledgerList()`, whose separators already draw it.
    var ledgerRowDividers: Bool {
        get { self[LedgerRowDividersKey.self] }
        set { self[LedgerRowDividersKey.self] = newValue }
    }
}
