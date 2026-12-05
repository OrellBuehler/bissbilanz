import Foundation
import SwiftData

#if DEBUG

/// The launch the workflow UI tests (`BissbilanzUITests`) ask for. `-ui_test_mode fresh` starts
/// like a new install, on the sign-in screen; `-ui_test_mode local` in Local mode. Either way the
/// app runs on an in-memory store with tips off and forgets the mode, tab bar and fasts an earlier
/// launch left in the defaults. `UI_TEST_FOODS` holds a JSON array of food records to start with,
/// and `UI_TEST_SCANNED_BARCODE` is what the barcode scanner reads instead of opening the camera.
enum UITestLaunch {
    static let modeKey = "ui_test_mode"
    static let foodsKey = "UI_TEST_FOODS"
    static let scannedBarcodeKey = "UI_TEST_SCANNED_BARCODE"

    static var mode: String? {
        UserDefaults.standard.string(forKey: modeKey)
    }

    static var isRequested: Bool {
        mode != nil
    }

    static var scannedBarcode: String? {
        guard isRequested else { return nil }
        return ProcessInfo.processInfo.environment[scannedBarcodeKey]
    }

    /// Runs before the screens read the defaults, right after the mode manager is built.
    @MainActor
    static func prepare(appMode: AppModeManager) {
        guard let mode else { return }
        UserDefaults.standard.removeObject(forKey: TabBarLayout.storageKey)
        UserDefaults.standard.removeObject(forKey: TabBarLayout.landingStorageKey)
        let group = UserDefaults(suiteName: WidgetSnapshotStore.appGroupId)
        group?.removeObject(forKey: FastingSessionStore.currentKey)
        group?.removeObject(forKey: FastingSessionStore.historyKey)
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
