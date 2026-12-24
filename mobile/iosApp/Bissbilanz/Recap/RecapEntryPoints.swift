import SwiftUI

/// Announces the newest review on Today from 31 December to the end of
/// January, until it is opened or put away.
struct RecapBanner: View {
    let year: Int
    let onOpen: () -> Void
    let onDismiss: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(L10n.recapBannerTitle(year: year))
                .ledgerType(.title)
                .accessibilityAddTraits(.isHeader)
            Text(L10n.recapBannerBody)
                .ledgerType(.bodyDense)
            HStack(spacing: 16) {
                Button(action: onOpen) {
                    Text(L10n.recapBannerAction)
                        .ledgerType(.button)
                        .foregroundStyle(RecapPalette.ink)
                        .padding(.horizontal, 16)
                        .frame(minHeight: Ledger.Metric.controlHeight)
                        .background(RecapPalette.paper, in: .rect(cornerRadius: Ledger.Radius.control))
                }
                Button(action: onDismiss) {
                    Text(L10n.recapBannerDismiss)
                        .ledgerType(.textButton)
                        .frame(minHeight: Ledger.Metric.controlHeight)
                }
            }
            .buttonStyle(.ledgerPress)
            .padding(.top, 8)
        }
        .foregroundStyle(RecapPalette.paper)
        .padding(.horizontal, 20)
        .padding(.vertical, 18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RecapPalette.blue, in: .rect(cornerRadius: Ledger.Radius.large))
    }
}

/// Every review there is, at the top of Insights.
struct RecapSection: View {
    let years: [RecapYear]
    let onOpen: (RecapYear) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(L10n.recapSectionTitle)
            ForEach(years) { recap in
                Button {
                    onOpen(recap)
                } label: {
                    LedgerRow(
                        label: String(recap.year),
                        value: recap.preview ? L10n.recapSectionPreview : L10n.recapBannerAction,
                        valueColor: recap.preview ? Ledger.secondary : Ledger.accent,
                        minHeight: Ledger.Metric.formRowHeight,
                        valueType: .bodyDense
                    )
                }
                .buttonStyle(.ledgerPress)
            }
        }
    }
}

extension View {
    func recapCover(_ recap: Binding<RecapYear?>) -> some View {
        fullScreenCover(item: recap) { RecapView(year: $0.year) }
    }

    /// Looks for a review to announce whenever the app comes to the front, and
    /// presents the one that is opened. On a view that stays: the banner goes
    /// away the moment its review loads.
    func recapAnnouncement(_ recap: Binding<RecapYear?>) -> some View {
        modifier(RecapAnnouncement(recap: recap))
    }
}

private struct RecapAnnouncement: ViewModifier {
    @Binding var recap: RecapYear?

    @Environment(RecapStore.self) private var recaps: RecapStore?
    @Environment(\.scenePhase) private var scenePhase

    func body(content: Content) -> some View {
        content
            .recapCover($recap)
            .task(id: scenePhase) {
                if scenePhase == .active { await recaps?.refreshAnnouncement() }
            }
    }
}
