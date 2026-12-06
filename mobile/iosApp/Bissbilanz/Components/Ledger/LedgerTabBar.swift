import SwiftUI
import UIKit

extension View {
    /// A tab's content under the Ledger tab bar (drawn over the `TabView` by
    /// `ContentView`): the system bar hidden, and the bar's height added to the
    /// bottom safe area of the tab's view controller. A SwiftUI inset on the
    /// tab does not reach the screens a `NavigationStack` pushes (they are
    /// UIKit children), so the inset is set there, where every screen of the
    /// tab, the root and everything pushed, inherits it: content ends above
    /// the bar, and a screen's own bottom bar (a log bar, a composer) sits on
    /// top of it.
    func ledgerTabContent(barHeight: CGFloat) -> some View {
        toolbar(.hidden, for: .tabBar)
            .background(LedgerTabBarInset(height: barHeight))
    }
}

/// Sets `additionalSafeAreaInsets.bottom` of the view controller that holds
/// the tab (the child of the `UITabBarController`) to the Ledger tab bar's
/// height.
private struct LedgerTabBarInset: UIViewRepresentable {
    let height: CGFloat

    func makeUIView(context _: Context) -> LedgerTabBarInsetView {
        LedgerTabBarInsetView()
    }

    func updateUIView(_ view: LedgerTabBarInsetView, context _: Context) {
        view.height = height
    }
}

private final class LedgerTabBarInsetView: UIView {
    var height: CGFloat = 0 {
        didSet { apply() }
    }

    override init(frame: CGRect) {
        super.init(frame: frame)
        isUserInteractionEnabled = false
    }

    @available(*, unavailable)
    required init?(coder _: NSCoder) {
        nil
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        apply()
    }

    private func apply() {
        guard window != nil, let controller = tabController else { return }
        if controller.additionalSafeAreaInsets.bottom != height {
            controller.additionalSafeAreaInsets.bottom = height
        }
    }

    /// The first view controller up the responder chain, then up its parents
    /// to the one the tab bar controller holds.
    private var tabController: UIViewController? {
        var responder: UIResponder? = next
        while let current = responder, !(current is UIViewController) {
            responder = current.next
        }
        var controller = responder as? UIViewController
        while let candidate = controller {
            if candidate.parent is UITabBarController { return candidate }
            controller = candidate.parent
        }
        return nil
    }
}

/// One text item of `LedgerTabBar`.
struct LedgerTabItem: Identifiable, Equatable {
    let id: String
    let title: String
    var badge = 0
}

/// The app's tab bar, drawn over the native `TabView` (whose own bar is
/// hidden): ground colour, hairline top border, text-only items, the selected
/// one in ink with a 2-point bar on its top edge, and the round ink "+" in the
/// centre slot. Items share the width by their natural size, shrinking text
/// only when the German labels would not fit otherwise.
struct LedgerTabBar<Plus: View>: View {
    let items: [LedgerTabItem]
    @Binding var selection: String
    @ViewBuilder let plus: Plus

    /// The "+" goes after this many items: the middle for an even count,
    /// one left of it for an odd one.
    private var plusIndex: Int {
        items.count / 2
    }

    var body: some View {
        VStack(spacing: 0) {
            Rectangle()
                .fill(Ledger.hairline)
                .frame(height: Ledger.Metric.hairline)
            LedgerTabBarLayout(plusIndex: plusIndex) {
                ForEach(Array(items.prefix(plusIndex))) { item in
                    LedgerTabButton(item: item, isSelected: item.id == selection) { selection = item.id }
                }
                plus
                ForEach(Array(items.dropFirst(plusIndex))) { item in
                    LedgerTabButton(item: item, isSelected: item.id == selection) { selection = item.id }
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 7)
        }
        .background(Ledger.ground.ignoresSafeArea(edges: .bottom))
        // Like the system tab bar, the labels stop growing at large text sizes;
        // a long press shows them in the large content viewer instead.
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
    }
}

private struct LedgerTabButton: View {
    let item: LedgerTabItem
    let isSelected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(alignment: .firstTextBaseline, spacing: 3) {
                ZStack {
                    // Reserves the selected weight's width so nothing shifts.
                    Text(item.title)
                        .ledgerType(.labelStrong)
                        .hidden()
                    Text(item.title)
                        .ledgerType(isSelected ? .labelStrong : .labelMedium)
                        .foregroundStyle(isSelected ? Ledger.ink : Ledger.secondary)
                }
                if item.badge > 0 {
                    Text(verbatim: "\(item.badge)")
                        .ledgerType(.meta)
                        .foregroundStyle(Ledger.accent)
                }
            }
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            .padding(.horizontal, 2)
            .frame(maxWidth: .infinity, minHeight: Ledger.Metric.largeControlHeight)
            .overlay(alignment: .top) {
                if isSelected {
                    Rectangle()
                        .fill(Ledger.ink)
                        .frame(height: 2)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(item.title)
        .accessibilityValue(item.badge > 0 ? L10n.ledgerTabBadge(item.badge) : "")
        .accessibilityAddTraits(isSelected ? [.isSelected] : [])
        .accessibilityIdentifier("tab.\(item.id)")
        .accessibilityShowsLargeContentViewer {
            Text(item.title)
        }
    }
}

/// The round ink "+" of the tab bar.
struct LedgerTabPlusGlyph: View {
    var body: some View {
        Image(systemName: "plus")
            .font(.system(size: 22, weight: .semibold))
            .foregroundStyle(Ledger.onInk)
            .frame(width: Ledger.Metric.largeControlHeight, height: Ledger.Metric.largeControlHeight)
            .background(Ledger.ink, in: Circle())
            .contentShape(Circle())
    }
}

/// Lays the tab items out side by side: the "+" (the subview at `plusIndex`)
/// in a fixed 64-wide slot, every other item as wide as its label plus an
/// equal share of the space left over; when the labels do not fit, they are
/// narrowed in proportion and their text shrinks.
struct LedgerTabBarLayout: Layout {
    let plusIndex: Int
    var plusWidth: CGFloat = 64

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache _: inout ()) -> CGSize {
        let ideal = subviews.map { $0.sizeThatFits(.unspecified) }
        let width = proposal.width ?? ideal.reduce(0) { $0 + $1.width }
        let height = ideal.map(\.height).max() ?? 0
        return CGSize(width: width, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal _: ProposedViewSize, subviews: Subviews, cache _: inout ()) {
        guard !subviews.isEmpty else { return }
        let hasPlus = subviews.indices.contains(plusIndex)
        let itemCount = subviews.count - (hasPlus ? 1 : 0)
        let available = bounds.width - (hasPlus ? plusWidth : 0)
        var ideals = subviews.map { $0.sizeThatFits(.unspecified).width }
        if hasPlus { ideals[plusIndex] = 0 }
        let total = ideals.reduce(0, +)
        let slack = available - total
        var x = bounds.minX
        for (index, subview) in subviews.enumerated() {
            let width: CGFloat = if hasPlus && index == plusIndex {
                plusWidth
            } else if slack >= 0 {
                ideals[index] + slack / CGFloat(max(itemCount, 1))
            } else {
                ideals[index] * available / max(total, 1)
            }
            subview.place(
                at: CGPoint(x: x + width / 2, y: bounds.midY),
                anchor: .center,
                proposal: ProposedViewSize(width: width, height: bounds.height)
            )
            x += width
        }
    }
}

/// What the "+" asks for. Presented by `ContentView` above the tabs so it works
/// from every tab; the dashboard reloads when `dismissedCount` moves.
struct LogFoodRequest: Identifiable {
    enum Kind {
        case search
        case quickEntry
        case aiMeal
    }

    let id = UUID()
    let kind: Kind
    let date: String
    /// Preselects the meal in Log food (the "+" on a dashboard meal).
    var mealType: String?
}

@MainActor
@Observable
final class LogFoodLauncher {
    /// The day the dashboard is showing when it is not today, so "+" logs to it.
    var dashboardDate: String?
    var request: LogFoodRequest?
    var dismissedCount = 0
}
