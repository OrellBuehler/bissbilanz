import ActivityKit
import SwiftUI
import WidgetKit

/// Lock-screen banner + Dynamic Island for a running fast, in the Ledger look of
/// the app's running fast (the views live in
/// `PhoneShared/WidgetViews/FastingActivityViews.swift`, so the app's debug
/// widget gallery can draw them). All timers are date-relative
/// (`Text(timerInterval:)` / `ProgressView(timerInterval:)`), so iOS advances
/// them on-device with no running app process and no push — see
/// `FastingActivityAttributes`. The "End Fast" button runs `EndFastIntent` in
/// the app's process straight from the lock screen.
///
/// The banner sits on the Ledger ground (`activityBackgroundTint`) in the
/// system's light or dark appearance; the Dynamic Island is always black, so
/// its views draw with the dark tokens.
///
/// `.supplementalActivityFamilies([.small])` opts the activity into the Apple
/// Watch Smart Stack. Without it watchOS synthesises a card from the app name
/// plus the Dynamic Island's compact leading/trailing views only — an icon, a
/// ring and an empty middle, with no way to tell what is running or for how
/// long. With it, `FastingLockScreenView` renders a wrist-sized layout for
/// `ActivityFamily.small` instead.
///
/// iOS 27 (WWDC26 "Live Activities essentials", session 223) shows the
/// `compactLeading`/`compactTrailing`/`minimal` views in the landscape
/// Dynamic Island too — previously portrait-only — and adds
/// `isDynamicIslandLimitedInWidth` so a view can fall back to an icon-only
/// design there. Verified against the environment value's own reference page
/// (iOS 27 only): it only ever affects those three views, and ours already
/// render an icon (`compactLeading`) or a bare, label-less progress ring
/// (`compactTrailing`/`minimal`) with no text that could overflow, so no
/// layout branch is needed here — they already satisfy the width-limited
/// requirement. The elapsed time there would not fit, so those keep the
/// system ring; the expanded island and the banner draw the bar.
struct FastingLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: FastingActivityAttributes.self) { context in
            FastingLockScreenView(state: context.state)
        } dynamicIsland: { context in
            let strings = WidgetStrings(localeCode: WidgetSnapshotStore.currentLocaleCode())
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    FastingIslandElapsed(state: context.state, strings: strings)
                        .environment(\.colorScheme, .dark)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    FastingIslandRemaining(state: context.state, strings: strings)
                        .environment(\.colorScheme, .dark)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    FastingIslandBottom(state: context.state, strings: strings)
                        .environment(\.colorScheme, .dark)
                }
            } compactLeading: {
                FastingIslandGlyph(strings: strings)
                    .environment(\.colorScheme, .dark)
            } compactTrailing: {
                FastingIslandRing(state: context.state)
                    .environment(\.colorScheme, .dark)
            } minimal: {
                FastingIslandRing(state: context.state)
                    .environment(\.colorScheme, .dark)
            }
            .keylineTint(Ledger.secondary)
        }
        .supplementalActivityFamilies([.small])
    }
}

struct FastingLockScreenView: View {
    @Environment(\.activityFamily) private var activityFamily

    let state: FastingActivityAttributes.ContentState

    private var strings: WidgetStrings {
        WidgetStrings(localeCode: WidgetSnapshotStore.currentLocaleCode())
    }

    var body: some View {
        Group {
            switch activityFamily {
            case .small:
                FastingSmartStackView(state: state, strings: strings)
            default:
                FastingBannerView(state: state, strings: strings)
            }
        }
        .widgetTypeLimit()
        // The Ledger ground behind the banner, edge to edge on the Lock Screen
        // and in StandBy (iOS 27 scales this presentation up to 200% there).
        .activityBackgroundTint(Ledger.ground)
        .activitySystemActionForegroundColor(Ledger.ink)
    }
}
