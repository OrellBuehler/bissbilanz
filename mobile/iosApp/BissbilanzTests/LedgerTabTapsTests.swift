@testable import Bissbilanz
import Testing
import UIKit

@Suite("Tab bar taps")
struct LedgerTabTapsTests {
    private let home = TabBarLayout.homeId

    @Test("A tap on another tab selects it and pops nothing")
    func otherTabSelects() {
        var taps = LedgerTabTaps()
        #expect(taps.tap("foods", selected: home) == "foods")
        #expect(taps.tap(home, selected: "foods") == home)
        #expect(taps.popRequest(for: home) == 0)
        #expect(taps.popRequest(for: "foods") == 0)
    }

    @Test("A tap on the tab showing pops only that tab, once per tap")
    func selectedTabPops() {
        var taps = LedgerTabTaps()
        #expect(taps.tap(home, selected: home) == nil)
        #expect(taps.popRequest(for: home) == 1)
        #expect(taps.tap(home, selected: home) == nil)
        #expect(taps.popRequest(for: home) == 2)
        #expect(taps.tap(TabBarLayout.settingsId, selected: TabBarLayout.settingsId) == nil)
        #expect(taps.popRequest(for: TabBarLayout.settingsId) == 1)
        #expect(taps.popRequest(for: home) == 2)
        #expect(taps.popRequest(for: "foods") == 0)
    }

    @Test("Switching away and back leaves the count alone, so a switch never pops")
    func switchKeepsCount() {
        var taps = LedgerTabTaps()
        _ = taps.tap(home, selected: home)
        _ = taps.tap("chat", selected: home)
        _ = taps.tap(home, selected: "chat")
        #expect(taps.popRequest(for: home) == 1)
        #expect(taps.popRequest(for: "chat") == 0)
    }

    @Test("A request without a tap, as a widget's plain tap makes, pops that tab once")
    func requestPopCounts() {
        var taps = LedgerTabTaps()
        taps.requestPop(home)
        #expect(taps.popRequest(for: home) == 1)
        #expect(taps.popRequest(for: TabBarLayout.settingsId) == 0)
        #expect(taps.tap(home, selected: home) == nil)
        #expect(taps.popRequest(for: home) == 2)
    }
}

@Suite("Tab stack")
@MainActor
struct LedgerTabStackTests {
    private func stack(_ depth: Int) -> UINavigationController {
        let navigation = UINavigationController()
        navigation.setViewControllers((0 ..< depth).map { _ in UIViewController() }, animated: false)
        return navigation
    }

    @Test("The tab's stack goes back to its first screen")
    func popsToRoot() {
        let tab = UIViewController()
        let navigation = stack(3)
        let root = navigation.viewControllers[0]
        tab.addChild(navigation)
        #expect(LedgerTabStack.popToRoot(in: tab, animated: false))
        #expect(navigation.viewControllers == [root])
    }

    @Test("The shallowest stack is the tab's; one nested in a pushed screen goes with that screen")
    func popsOuterStack() {
        let tab = UIViewController()
        let host = UIViewController()
        tab.addChild(host)
        let outer = stack(2)
        host.addChild(outer)
        let inner = stack(2)
        outer.viewControllers[1].addChild(inner)
        #expect(LedgerTabStack.navigationControllers(in: tab) == [outer, inner])
        #expect(LedgerTabStack.popToRoot(in: tab, animated: false))
        #expect(outer.viewControllers.count == 1)
        #expect(LedgerTabStack.navigationControllers(in: tab) == [outer])
    }

    @Test("A wrapping stack with nothing pushed is passed over for the one inside it")
    func skipsWrapperAtRoot() {
        let wrapper = stack(1)
        let inner = stack(3)
        wrapper.viewControllers[0].addChild(inner)
        #expect(LedgerTabStack.popToRoot(in: wrapper, animated: false))
        #expect(wrapper.viewControllers.count == 1)
        #expect(inner.viewControllers.count == 1)
    }

    @Test("A tab that is itself a navigation controller pops too")
    func tabIsTheStack() {
        let navigation = stack(2)
        #expect(LedgerTabStack.popToRoot(in: navigation, animated: false))
        #expect(navigation.viewControllers.count == 1)
    }

    @Test("A tap while a push is running pops once the push has ended")
    func popsAfterRunningTransition() async throws {
        let scene = try #require(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = UIWindow(windowScene: scene)
        let root = AppearanceProbe()
        let navigation = UINavigationController(rootViewController: root)
        window.rootViewController = navigation
        window.isHidden = false
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }
        // A stack that has not appeared yet pushes without a transition.
        let appeared = try await waitUntil { root.hasAppeared && navigation.transitionCoordinator == nil }
        try #require(appeared)

        navigation.pushViewController(UIViewController(), animated: true)
        let transitioning = try await waitUntil { navigation.transitionCoordinator != nil }
        try #require(transitioning)
        #expect(LedgerTabStack.popToRoot(in: navigation, animated: false))
        #expect(navigation.viewControllers.count == 2)
        let popped = try await waitUntil { navigation.viewControllers.count == 1 }
        #expect(popped)
    }

    private func waitUntil(_ condition: () -> Bool) async throws -> Bool {
        for _ in 0 ..< 150 where !condition() {
            try await Task.sleep(for: .milliseconds(20))
        }
        return condition()
    }

    @Test("At its root the stack stays, and a tab without one reports it")
    func rootOrNoStack() {
        let tab = UIViewController()
        #expect(LedgerTabStack.navigationControllers(in: tab).isEmpty)
        #expect(!LedgerTabStack.popToRoot(in: tab, animated: false))
        let navigation = stack(1)
        let root = navigation.viewControllers[0]
        tab.addChild(navigation)
        #expect(LedgerTabStack.popToRoot(in: tab, animated: false))
        #expect(navigation.viewControllers == [root])
    }
}

private final class AppearanceProbe: UIViewController {
    private(set) var hasAppeared = false

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        hasAppeared = true
    }
}
