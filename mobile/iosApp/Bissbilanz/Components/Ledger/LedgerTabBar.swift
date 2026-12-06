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
    /// top of it. Each time `popRequest` moves, the tab goes back to its first
    /// screen (`LedgerTabTaps`).
    func ledgerTabContent(barHeight: CGFloat, popRequest: Int) -> some View {
        toolbar(.hidden, for: .tabBar)
            .background(LedgerTabBridge(height: barHeight, popRequest: popRequest))
    }
}

/// The tab's view controller (the child of the `UITabBarController`): its
/// `additionalSafeAreaInsets.bottom` set to the Ledger tab bar's height, and
/// its navigation stack popped to the root when `popRequest` moves.
private struct LedgerTabBridge: UIViewRepresentable {
    let height: CGFloat
    let popRequest: Int

    func makeUIView(context _: Context) -> LedgerTabBridgeView {
        LedgerTabBridgeView(popRequest: popRequest)
    }

    func updateUIView(_ view: LedgerTabBridgeView, context _: Context) {
        view.height = height
        view.popRequest = popRequest
    }
}

private final class LedgerTabBridgeView: UIView {
    var height: CGFloat = 0 {
        didSet { apply() }
    }

    var popRequest: Int {
        didSet {
            guard popRequest != oldValue else { return }
            // After the SwiftUI update that delivered it: the pop writes the
            // stack's navigation state back.
            Task { @MainActor [weak self] in
                self?.popToRoot()
            }
        }
    }

    init(popRequest: Int) {
        self.popRequest = popRequest
        super.init(frame: .zero)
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

    private func popToRoot() {
        if let controller = tabController, LedgerTabStack.popToRoot(in: controller, animated: true) {
            return
        }
        ErrorReporter.addBreadcrumb("Tab re-tap found no navigation stack", category: "navigation")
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

/// A tab's navigation stack, popped through UIKit: the stacks push with
/// view-destination links and keep no path, so SwiftUI has no handle to pop
/// them. Their `UINavigationController` pops as its back button does, and
/// SwiftUI follows (`navigationDestination` bindings included).
@MainActor
enum LedgerTabStack {
    /// The navigation controllers under the tab, shallowest first: the tab's
    /// own stack before any nested in a screen it pushed.
    static func navigationControllers(in tab: UIViewController) -> [UINavigationController] {
        var found: [UINavigationController] = []
        var queue = [tab]
        while !queue.isEmpty {
            let controller = queue.removeFirst()
            if let navigation = controller as? UINavigationController {
                found.append(navigation)
            }
            queue.append(contentsOf: controller.children)
        }
        return found
    }

    /// Pops the shallowest stack with a screen pushed back to its first one.
    /// While a push, a pop or a sheet's dismissal runs, the pop waits for it
    /// to end and looks again. False when the tab holds no stack.
    static func popToRoot(in tab: UIViewController, animated: Bool) -> Bool {
        let stacks = navigationControllers(in: tab)
        guard let stack = stacks.first(where: { $0.viewControllers.count > 1 }) else { return !stacks.isEmpty }
        if let transition = stack.transitionCoordinator {
            transition.animate(alongsideTransition: nil) { [weak tab] _ in
                guard let tab else { return }
                Task { @MainActor in
                    _ = LedgerTabStack.popToRoot(in: tab, animated: animated)
                }
            }
        } else {
            stack.popToRootViewController(animated: animated)
        }
        return true
    }
}

/// The Ledger tab bar's taps, handled as on the system tab bar: a tap on
/// another tab selects it, showing the screen it was left on; a tap on the
/// tab showing takes it back to its first screen. Those are counted per tab,
/// and the tab's content pops when its count moves (`ledgerTabContent`).
struct LedgerTabTaps: Equatable {
    private(set) var popRequests: [String: Int] = [:]

    /// The tab to select, or nil when `tapped` is showing and pops instead.
    mutating func tap(_ tapped: String, selected: String) -> String? {
        guard tapped == selected else { return tapped }
        requestPop(tapped)
        return nil
    }

    /// Back to the first screen without a tap, for a link that promises the
    /// tab's root (a widget's plain tap opens the dashboard).
    mutating func requestPop(_ tab: String) {
        popRequests[tab, default: 0] += 1
    }

    func popRequest(for tab: String) -> Int {
        popRequests[tab] ?? 0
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
/// only when the German labels would not fit otherwise. A tap reports the
/// item's id to `onTap`, the selected one's too (`LedgerTabTaps`).
struct LedgerTabBar<Plus: View>: View {
    let items: [LedgerTabItem]
    let selection: String
    let onTap: (String) -> Void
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
                    LedgerTabButton(item: item, isSelected: item.id == selection) { onTap(item.id) }
                }
                plus
                ForEach(Array(items.dropFirst(plusIndex))) { item in
                    LedgerTabButton(item: item, isSelected: item.id == selection) { onTap(item.id) }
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
