import Foundation
import SwiftData
import SwiftUI
import UIKit

extension View {
    /// SwiftUI without animations when a workflow UI test asks for it; see `UITestLaunch`.
    @ViewBuilder
    func uiTestAnimations() -> some View {
        #if DEBUG
        if UITestLaunch.disablesAnimations {
            transaction { transaction in
                transaction.animation = nil
                transaction.disablesAnimations = true
            }
        } else {
            self
        }
        #else
        self
        #endif
    }
}

#if DEBUG

/// The launch the workflow UI tests (`BissbilanzUITests`) ask for. `-ui_test_mode fresh` starts
/// like a new install, on the sign-in screen; `-ui_test_mode local` in Local mode. Either way the
/// app runs on an in-memory store with tips off and forgets everything an earlier launch left in the
/// defaults. `UI_TEST_FOODS` holds a JSON array of food records to start with,
/// and `UI_TEST_SCANNED_BARCODE` is what the barcode scanner reads instead of opening the camera.
/// `-ui_test_animations off` runs UIKit and SwiftUI without animations.
enum UITestLaunch {
    static let modeKey = "ui_test_mode"
    static let animationsKey = "ui_test_animations"
    static let foodsKey = "UI_TEST_FOODS"
    static let scannedBarcodeKey = "UI_TEST_SCANNED_BARCODE"

    static var mode: String? {
        UserDefaults.standard.string(forKey: modeKey)
    }

    static var isRequested: Bool {
        mode != nil
    }

    static let disablesAnimations = isRequested && UserDefaults.standard.string(forKey: animationsKey) == "off"

    /// Runs in the app's init, before any window or view is built.
    @MainActor
    static func applyAnimations() {
        if disablesAnimations {
            UIView.setAnimationsEnabled(false)
        }
    }

    static var scannedBarcode: String? {
        guard isRequested else { return nil }
        return ProcessInfo.processInfo.environment[scannedBarcodeKey]
    }

    /// Forgets whatever an earlier launch left in the app's and the App Group's defaults and its
    /// running workout, so every test starts from a new install's settings. The launch arguments
    /// (`-ui_test_mode`, `-app_locale`) live in a domain of their own and stay. Runs first thing in
    /// the app's init.
    static func resetDefaults() {
        guard isRequested else { return }
        if let domain = Bundle.main.bundleIdentifier {
            UserDefaults.standard.removePersistentDomain(forName: domain)
        }
        UserDefaults(suiteName: WidgetSnapshotStore.appGroupId)?.removePersistentDomain(forName: WidgetSnapshotStore.appGroupId)
        WorkoutDraftFile.standard().wipe()
    }

    /// Runs right after the mode manager is built, before the screens read the mode.
    @MainActor
    static func prepare(appMode: AppModeManager) {
        guard let mode else { return }
        if mode == "local" {
            appMode.setMode(.local)
        } else {
            appMode.clear()
        }
    }

    @MainActor
    static func seed(container: ModelContainer) throws {
        guard let raw = ProcessInfo.processInfo.environment[foodsKey] else { return }
        guard let records = try JSONSerialization.jsonObject(with: Data(raw.utf8)) as? [[String: Any]] else {
            throw CocoaError(.coderReadCorrupt)
        }
        let context = container.mainContext
        for record in records {
            try context.insert(LocalFood(food: JSONPatch.decode(Food.self, from: record)))
        }
        try context.save()
    }
}

#endif
