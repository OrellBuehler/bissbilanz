import SwiftUI

/// Debug store-screenshot runs only: which part of Settings to show on launch
/// (`-store_screenshot_settings reminders`), so the capture script reaches the
/// subpages and the lower groups without a tap. Nil in every other run.
enum SettingsScreenshotRoute: String, Hashable, Identifiable {
    case goals
    case scrollCenter = "scroll-center"
    case scrollBottom = "scroll-bottom"
    case reminders
    case reminderEdit = "reminder-edit"
    case tabs
    case layout
    case health
    case maintenance
    case assistant
    case nutrients
    case chat
    case chatPreview = "chat-preview"
    /// Tab screens and a food pushed onto Settings' stack: the back button,
    /// and the content and bottom bars ending above the tab bar.
    case insights
    case foods
    case fasting
    case food
    case signIn = "sign-in"
    case updateRequired = "update-required"
    case storeUnavailable = "store-unavailable"

    var id: String {
        rawValue
    }

    static let launchKey = "store_screenshot_settings"

    static var requested: SettingsScreenshotRoute? {
        #if DEBUG
        guard StoreScreenshotSeed.isRequested else { return nil }
        return UserDefaults.standard.string(forKey: launchKey).flatMap(SettingsScreenshotRoute.init(rawValue:))
        #else
        return nil
        #endif
    }

    /// Where the settings list starts scrolled to.
    var scrollAnchor: UnitPoint? {
        switch self {
        case .scrollCenter: .center
        case .scrollBottom: .bottom
        default: nil
        }
    }

    /// Pushed onto Settings' own stack (the others are not pages).
    var isPage: Bool {
        switch self {
        case .goals, .scrollCenter, .scrollBottom, .signIn, .updateRequired, .storeUnavailable, .reminderEdit: false
        default: true
        }
    }

    /// Shown full screen over Settings: the blocking root screens, which the
    /// app only reaches through states a demo run cannot produce.
    var isCover: Bool {
        switch self {
        case .updateRequired, .storeUnavailable: true
        default: false
        }
    }

    /// Opened as a sheet over Settings.
    var isSheet: Bool {
        self == .reminderEdit
    }
}

/// The tab a store-screenshot run opens on when the script asks for Settings,
/// which the tab bar always shows but `TabBarLayout` never lands on.
enum StoreScreenshotLaunch {
    static var initialTab: String? {
        #if DEBUG
        guard StoreScreenshotSeed.isRequested,
              UserDefaults.standard.string(forKey: TabBarLayout.landingStorageKey) == TabBarLayout.settingsId
        else { return nil }
        return TabBarLayout.settingsId
        #else
        return nil
        #endif
    }
}

/// The page a screenshot route pushes.
struct SettingsScreenshotDestination: View {
    let route: SettingsScreenshotRoute
    @Binding var preferences: Preferences

    var body: some View {
        switch route {
        case .reminders:
            RemindersView()
        case .tabs:
            TabSelectionView()
        case .layout:
            DashboardLayoutView()
        case .health:
            AppleHealthSettingsView()
        case .maintenance:
            MaintenanceView()
        case .assistant:
            ConnectAssistantView()
        case .nutrients:
            VisibleNutrientsView(preferences: $preferences)
        case .chat:
            ChatHomeView()
        case .chatPreview:
            #if DEBUG
            ChatScreenshotPreview()
            #else
            EmptyView()
            #endif
        case .insights:
            NavigableTab.insights.screen
        case .foods:
            NavigableTab.foods.screen
        case .fasting:
            NavigableTab.fasting.screen
        case .food:
            FoodDetailView(foodId: "demo-food-yogurt")
        case .goals, .scrollCenter, .scrollBottom, .signIn, .updateRequired, .storeUnavailable, .reminderEdit:
            EmptyView()
        }
    }
}

/// The sheet a screenshot route opens: the first demo reminder in its editor.
struct SettingsScreenshotSheet: View {
    @Environment(ReminderRepository.self) private var reminderRepository

    var body: some View {
        ReminderEditSheet(reminder: reminderRepository.reminders().first)
    }
}

/// The cover and sheet of the screenshot routes, kept out of Settings' body.
struct SettingsScreenshotPresentations: ViewModifier {
    @Binding var cover: SettingsScreenshotRoute?
    @Binding var sheet: SettingsScreenshotRoute?

    func body(content: Content) -> some View {
        content
            .fullScreenCover(item: $cover) { route in
                Group {
                    SettingsScreenshotCover(route: route)
                }
                .ledgerSheet()
            }
            .sheet(item: $sheet) { _ in
                Group {
                    SettingsScreenshotSheet()
                }
                .ledgerSheet()
            }
    }
}

/// The blocking root screen a screenshot route shows full screen.
struct SettingsScreenshotCover: View {
    let route: SettingsScreenshotRoute

    var body: some View {
        switch route {
        case .storeUnavailable:
            StoreUnavailableView(hasBackup: true)
        default:
            UpdateRequiredView(minVersion: "1.70.0")
        }
    }
}
