import SwiftUI

extension DashboardView {
    // MARK: - Empty State

    var emptyState: some View {
        LedgerEmptyState(title: L10n.noEntriesYet, message: L10n.tapToAdd) {
            if !selectedDate.isToday {
                Button(L10n.copyYesterday) {
                    showCopyConfirmation = true
                }
                .buttonStyle(.ledgerSecondary)
            }
        }
    }

    /// Shown when the live entries refresh failed and the local store is empty,
    /// so a swallowed network error isn't mistaken for a day with no food. The
    /// Retry button re-runs `loadData` directly — a reliable refresh path that
    /// doesn't depend on the pull-to-refresh gesture.
    var refreshErrorState: some View {
        LedgerEmptyState(title: L10n.somethingWentWrong, message: L10n.couldNotRefresh) {
            Button(L10n.retry) {
                Task { await loadData() }
            }
            .buttonStyle(.ledgerSecondary)
        }
    }

    // Logging starts from the tab bar's "+" (`ContentView`), which replaced the
    // dashboard's floating button.

    func showHelp(for slug: HelpSlug) {
        tipHelpSlug = slug
        showTipHelp = true
    }
}
