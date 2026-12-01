import SwiftUI

/// A section title, drawn as a Ledger section header (eyebrow + ink rule).
struct SectionTitle<Trailing: View>: View {
    let title: String
    let trailing: Trailing

    init(_ title: String, @ViewBuilder trailing: () -> Trailing) {
        self.title = title
        self.trailing = trailing()
    }

    var body: some View {
        LedgerSectionHeader(title) { trailing }
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

extension SectionTitle where Trailing == EmptyView {
    init(_ title: String) {
        self.init(title) { EmptyView() }
    }
}

/// The head of a group. Formerly an icon tile and a headline; now a Ledger
/// section header. `systemImage` and `tint` are kept for the call sites and
/// no longer drawn: colour is reserved for data.
struct CardHeader<Trailing: View>: View {
    let title: String
    let systemImage: String
    let tint: Color
    let trailing: Trailing

    init(
        _ title: String,
        systemImage: String,
        tint: Color = Brand.accent,
        @ViewBuilder trailing: () -> Trailing
    ) {
        self.title = title
        self.systemImage = systemImage
        self.tint = tint
        self.trailing = trailing()
    }

    var body: some View {
        LedgerSectionHeader(title) {
            trailing
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
        }
        .padding(.bottom, 2)
    }
}

extension CardHeader where Trailing == EmptyView {
    init(_ title: String, systemImage: String, tint: Color = Brand.accent) {
        self.init(title, systemImage: systemImage, tint: tint) { EmptyView() }
    }
}
