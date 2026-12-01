import SwiftUI
import UIKit

extension View {
    /// The app-wide Ledger defaults, applied once at the root next to
    /// `appTheme()`: ink tint, Geist body text, the Ledger toggle and progress
    /// styles. Everything a screen does not set itself inherits these.
    func ledgerTheme() -> some View {
        tint(Ledger.ink)
            .font(LedgerType.body.font)
            .foregroundStyle(Ledger.ink)
            .toggleStyle(LedgerToggleStyle())
            .progressViewStyle(LedgerProgressViewStyle())
    }
}

/// UIKit chrome SwiftUI has no hook for: navigation bars, the (hidden) system
/// tab bar, bottom toolbars, segmented pickers, search fields, alerts and the
/// pull-to-refresh spinner. Installed once before the first view is built.
@MainActor
enum LedgerAppearance {
    static func install() {
        installNavigationBar()
        installTabBar()
        installToolbar()
        installSegmentedControl()
        installSearchField()
        installSystemControls()
    }

    private static func attributes(
        _ type: LedgerType,
        color: UIColor,
        kern: CGFloat? = nil
    ) -> [NSAttributedString.Key: Any] {
        var attributes: [NSAttributedString.Key: Any] = [:]
        attributes[.font] = type.uiFont
        attributes[.foregroundColor] = color
        attributes[.kern] = kern ?? type.tracking
        return attributes
    }

    private static func installNavigationBar() {
        let standard = navigationAppearance(transparent: false)
        // At the top of a scroll view the bar sits flush with the screen, with
        // no background of its own: on iOS 26 an opaque background there hid
        // the large title (it draws beneath the bar's background layer).
        let edge = navigationAppearance(transparent: true)

        let proxy = UINavigationBar.appearance()
        proxy.standardAppearance = standard
        proxy.compactAppearance = standard
        proxy.scrollEdgeAppearance = edge
        proxy.compactScrollEdgeAppearance = edge
        proxy.tintColor = Ledger.UI.ink
    }

    /// Geist titles and bar buttons; ground with a hairline once content
    /// scrolls under the bar, nothing at the scroll edge.
    private static func navigationAppearance(transparent: Bool) -> UINavigationBarAppearance {
        let appearance = UINavigationBarAppearance()
        if transparent {
            appearance.configureWithTransparentBackground()
        } else {
            appearance.configureWithOpaqueBackground()
            appearance.backgroundColor = Ledger.UI.ground
            appearance.shadowColor = Ledger.UI.hairline
        }
        appearance.titleTextAttributes = attributes(
            LedgerType(face: .semibold, size: 17, tracking: -0.2, relativeTo: .headline),
            color: Ledger.UI.ink
        )
        var largeTitle: [NSAttributedString.Key: Any] = [:]
        largeTitle[.font] = LedgerType.titleLarge.uiFont
        largeTitle[.foregroundColor] = Ledger.UI.ink
        appearance.largeTitleTextAttributes = largeTitle

        let plain = UIBarButtonItemAppearance(style: .plain)
        plain.normal.titleTextAttributes = attributes(.textButton, color: Ledger.UI.ink)
        plain.disabled.titleTextAttributes = attributes(.textButton, color: Ledger.UI.tertiary)
        appearance.buttonAppearance = plain
        appearance.backButtonAppearance = plain

        let done = UIBarButtonItemAppearance(style: .done)
        done.normal.titleTextAttributes = attributes(.button, color: Ledger.UI.ink)
        done.disabled.titleTextAttributes = attributes(.button, color: Ledger.UI.tertiary)
        appearance.doneButtonAppearance = done
        return appearance
    }

    /// The system tab bar stays hidden behind `LedgerTabBar`; styled anyway so
    /// a screen that ever shows it does not look stock.
    private static func installTabBar() {
        let appearance = UITabBarAppearance()
        appearance.configureWithOpaqueBackground()
        appearance.backgroundColor = Ledger.UI.ground
        appearance.shadowColor = Ledger.UI.hairline
        let item = appearance.stackedLayoutAppearance
        item.normal.iconColor = Ledger.UI.secondary
        item.normal.titleTextAttributes = attributes(.labelMedium, color: Ledger.UI.secondary)
        item.selected.iconColor = Ledger.UI.ink
        item.selected.titleTextAttributes = attributes(.labelStrong, color: Ledger.UI.ink)
        let proxy = UITabBar.appearance()
        proxy.standardAppearance = appearance
        proxy.scrollEdgeAppearance = appearance
        proxy.tintColor = Ledger.UI.ink
    }

    private static func installToolbar() {
        let appearance = UIToolbarAppearance()
        appearance.configureWithOpaqueBackground()
        appearance.backgroundColor = Ledger.UI.ground
        appearance.shadowColor = Ledger.UI.hairline
        let plain = UIBarButtonItemAppearance(style: .plain)
        plain.normal.titleTextAttributes = attributes(.textButton, color: Ledger.UI.ink)
        appearance.buttonAppearance = plain
        let done = UIBarButtonItemAppearance(style: .done)
        done.normal.titleTextAttributes = attributes(.button, color: Ledger.UI.ink)
        appearance.doneButtonAppearance = done
        let proxy = UIToolbar.appearance()
        proxy.standardAppearance = appearance
        proxy.compactAppearance = appearance
        proxy.scrollEdgeAppearance = appearance
        proxy.tintColor = Ledger.UI.ink
    }

    /// `Picker(.segmented)`: solid ink selection with on-ink text on a
    /// raised track, Geist labels.
    private static func installSegmentedControl() {
        let proxy = UISegmentedControl.appearance()
        proxy.selectedSegmentTintColor = Ledger.UI.ink
        proxy.backgroundColor = Ledger.UI.raised
        proxy.setTitleTextAttributes(attributes(.labelMedium, color: Ledger.UI.ink), for: .normal)
        proxy.setTitleTextAttributes(attributes(.labelStrong, color: Ledger.UI.onInk), for: .selected)
        proxy.setTitleTextAttributes(attributes(.labelMedium, color: Ledger.UI.tertiary), for: .disabled)
    }

    /// `.searchable` fields: Geist text, ink cursor and Cancel button.
    private static func installSearchField() {
        UISearchBar.appearance().tintColor = Ledger.UI.ink
        let field = UITextField.appearance(whenContainedInInstancesOf: [UISearchBar.self])
        field.defaultTextAttributes = attributes(.body, color: Ledger.UI.ink)
        field.tintColor = Ledger.UI.ink
    }

    private static func installSystemControls() {
        UIView.appearance(whenContainedInInstancesOf: [UIAlertController.self]).tintColor = Ledger.UI.ink
        UIRefreshControl.appearance().tintColor = Ledger.UI.secondary
        UIDatePicker.appearance().tintColor = Ledger.UI.ink
        UIPageControl.appearance().currentPageIndicatorTintColor = Ledger.UI.ink
        UIPageControl.appearance().pageIndicatorTintColor = Ledger.UI.hairline
        UITextField.appearance().tintColor = Ledger.UI.ink
        UITextView.appearance().tintColor = Ledger.UI.ink
    }
}
