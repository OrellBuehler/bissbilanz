import SwiftUI

/// Four horizontally-paged tabs — Insights, Log, Weight, Sleep. Each tab is a
/// single glance in its own `NavigationStack`; logging opens from the toolbar
/// (a sheet for weight and sleep, a pushed detail for food). Complication deep
/// links (`WatchDeepLink`: `bissbilanz://log`, `…://weight`, …) jump straight to
/// a tab; the quick-log one (`…://quick-log`) also opens the voice log where
/// the watch offers it.
///
/// The watch is always Ledger's dark appearance on true black: ink text, Geist
/// and Geist Mono, colour only on the calorie figure and thin bars.
struct WatchRootView: View {
    private enum Tab: Hashable {
        case insights
        case log
        case weight
        case sleep
    }

    @State private var selection: Tab = Self.initialTab

    /// Set by the quick-log complication's link; the Log tab clears it.
    @State private var opensVoiceLog = false

    private static var initialTab: Tab {
        #if DEBUG
        guard WatchScreenshotSeed.isRequested else { return .insights }
        switch WatchScreenshotSeed.screen {
        case .insights, .meals, .complications, .proteinComplications, .macroComplications, .weightComplications:
            return .insights
        case .log, .logDetail, .voice, .voiceConfirm: return .log
        case .weight, .weightLog: return .weight
        case .sleep, .sleepLog: return .sleep
        }
        #else
        return .insights
        #endif
    }

    private static func tab(for link: WatchDeepLink) -> Tab {
        switch link {
        case .insights: .insights
        case .log, .quickLog: .log
        case .weight: .weight
        case .sleep: .sleep
        }
    }

    var body: some View {
        Group {
            #if DEBUG
            if WatchScreenshotSeed.isRequested, let page = WatchScreenshotSeed.screen.complicationPage {
                WatchComplicationGallery(page: page)
            } else {
                tabs
            }
            #else
            tabs
            #endif
        }
        // No app-wide tint: on watchOS a tinted toolbar button is filled with
        // the tint, which turned the system close button and the "+" into
        // blank ink circles. The one tinted button is the solid ink confirm.
        .foregroundStyle(Ledger.ink)
        .font(WatchType.body.font)
        .environment(\.colorScheme, .dark)
    }

    private var tabs: some View {
        TabView(selection: $selection) {
            NavigationStack {
                InsightsView()
            }
            .watchLedgerBackground()
            .tag(Tab.insights)

            NavigationStack {
                LogListView(opensVoiceLog: $opensVoiceLog)
            }
            .watchLedgerBackground()
            .tag(Tab.log)

            NavigationStack {
                WeightView()
            }
            .watchLedgerBackground()
            .tag(Tab.weight)

            NavigationStack {
                SleepView()
            }
            .watchLedgerBackground()
            .tag(Tab.sleep)
        }
        .tabViewStyle(.page)
        .onOpenURL { url in
            let link = WatchDeepLink(url: url)
            selection = Self.tab(for: link)
            opensVoiceLog = link == .quickLog
        }
    }
}

extension View {
    /// True black behind a tab: the Ledger ground on the watch, with no tinted
    /// gradient of its own.
    func watchLedgerBackground() -> some View {
        containerBackground(Ledger.ground, for: .tabView)
    }

    /// True black behind a sheet's navigation stack, in place of the system's
    /// sheet material (which lit up behind the focused stepper).
    func watchLedgerSheetBackground() -> some View {
        containerBackground(Ledger.ground, for: .navigation)
    }
}
