import SwiftUI
import WidgetKit

extension View {
    /// Debug builds only: the widget gallery over the app when a store-screenshot
    /// launch asks for it (`-store_screenshot_widgets <page>`). Nothing in release.
    func widgetGallery() -> some View {
        #if DEBUG
        modifier(WidgetGalleryHook())
        #else
        self
        #endif
    }
}

#if DEBUG

/// The pages of the widget gallery, one screenshot each.
enum WidgetGalleryPage: String {
    /// Calories, calories over the goal, protein, weight, scan, quick add.
    case small
    /// Macros, macros over the goal, favorites, quick add.
    case medium
    /// Day overview at the Pro Max size and at the iPhone SE size.
    case large
    /// The Lock Screen accessories, and the Home Screen tinted.
    case lock
    /// The fasting Live Activity: banner, Dynamic Island, Smart Stack.
    case activity

    static let launchKey = "store_screenshot_widgets"

    static var requested: WidgetGalleryPage? {
        guard StoreScreenshotSeed.isRequested else { return nil }
        return UserDefaults.standard.string(forKey: launchKey).flatMap(WidgetGalleryPage.init(rawValue:))
    }
}

/// Puts the gallery over the app for a store-screenshot launch that names a page.
private struct WidgetGalleryHook: ViewModifier {
    func body(content: Content) -> some View {
        content.overlay {
            if let page = WidgetGalleryPage.requested {
                WidgetGalleryView(page: page)
            }
        }
    }
}

/// Review screenshots of the widgets: the widget extension's own views
/// (`PhoneShared/WidgetViews`) at each family's size on a Pro Max, on the
/// Ledger ground with the system's 16-point content margins, from invented
/// demo data. Lock Screen and tinted renders are approximations (the system's
/// monochrome treatment is not applied here); Control Center controls are drawn
/// by the system and cannot be shown.
private struct WidgetGalleryView: View {
    let page: WidgetGalleryPage

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            switch page {
            case .small: WidgetGallerySmall()
            case .medium: WidgetGalleryMedium()
            case .large: WidgetGalleryLarge()
            case .lock: WidgetGalleryLock()
            case .activity: WidgetGalleryActivity()
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 4)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background((page == .lock ? Ledger.raised : Ledger.hairline).ignoresSafeArea())
        .environment(\.colorScheme, page == .lock ? .dark : colorScheme)
    }

    @Environment(\.colorScheme) private var colorScheme
}

/// Widget sizes on a 6.9-inch iPhone, and the medium and large ones on an
/// iPhone SE.
private enum GallerySize {
    static let small = CGSize(width: 170, height: 170)
    static let medium = CGSize(width: 364, height: 170)
    static let mediumSE = CGSize(width: 321, height: 148)
    static let large = CGSize(width: 364, height: 382)
    static let largeSE = CGSize(width: 321, height: 324)
    static let circular = CGSize(width: 76, height: 76)
}

/// One widget at its size: a caption, then the content inside the system's
/// margins on the Ledger ground with the Home Screen's corner radius.
private struct GalleryWidget<Content: View>: View {
    let title: String
    let size: CGSize
    var margins: CGFloat = 16
    var ground = true
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(verbatim: title)
                .font(.system(size: 10, weight: .medium))
                .foregroundStyle(Ledger.secondary)
                .lineLimit(1)
            content
                .padding(margins)
                .frame(width: size.width, height: size.height)
                .background {
                    if ground {
                        RoundedRectangle(cornerRadius: 22, style: .continuous).fill(Ledger.ground)
                    }
                }
                .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
                .allowsHitTesting(false)
        }
    }
}

/// Invented demo days, the numbers of the phone and watch store screenshots.
private enum GalleryData {
    static var locale: String {
        L10n.currentLocale.rawValue
    }

    static var german: Bool {
        locale == "de"
    }

    static var today: WidgetSnapshot {
        snapshot(calories: 1640, meals: [("Breakfast", 480), ("Lunch", 620), ("Snacks", 260), ("Dinner", 280)])
    }

    /// 140 kcal over the goal, with a custom meal type.
    static var over: WidgetSnapshot {
        snapshot(
            calories: 2340,
            meals: [("Breakfast", 480), ("Lunch", 820), ("Dinner", 640), ("Snacks", 260), (german ? "Zvieri" : "Pre-workout", 140)]
        )
    }

    static var foods: [WidgetSnapshot.FavoriteFood] {
        [
            food("oats", "Rolled oats", "Haferflocken", 187),
            food("yogurt", "Greek yogurt", "Griechischer Joghurt", 146),
            food("shake", "Whey protein shake", "Whey-Proteinshake", 114),
            food("chicken", "Chicken breast", "Pouletbrust", 165),
            food("banana", "Banana", "Banane", 107),
            food("salmon", "Salmon fillet", "Lachsfilet", 260),
        ]
    }

    static var fast: FastingActivityAttributes.ContentState {
        let start = Date().addingTimeInterval(-(14 * 3600 + 24 * 60))
        return FastingActivityAttributes.ContentState(startDate: start, targetEndDate: start.addingTimeInterval(16 * 3600))
    }

    private static func snapshot(calories: Double, meals: [(String, Double)]) -> WidgetSnapshot {
        let today = WidgetSnapshotStore.isoDateString(from: Date())
        return WidgetSnapshot(
            date: today,
            localeCode: locale,
            calories: calories,
            protein: 118,
            carbs: 168,
            fat: 54,
            fiber: 24,
            calorieGoal: 2200,
            proteinGoal: 150,
            carbGoal: 240,
            fatGoal: 70,
            fiberGoal: 30,
            meals: meals.map { WidgetSnapshot.Meal(mealType: $0.0, calories: $0.1) },
            latestWeightKg: 76.9,
            latestWeightDate: today,
            favorites: foods,
            generatedAt: Date()
        )
    }

    private static func food(_ key: String, _ en: String, _ de: String, _ calories: Double) -> WidgetSnapshot.FavoriteFood {
        WidgetSnapshot.FavoriteFood(id: "demo-food-\(key)", name: german ? de : en, calories: calories)
    }
}

private struct WidgetGallerySmall: View {
    private let tone = WidgetTone()

    var body: some View {
        HStack(spacing: 16) {
            GalleryWidget(title: "Calories", size: GallerySize.small) {
                MacroWidgetContent(snapshot: GalleryData.today, metric: .calories, family: .systemSmall, tone: tone)
            }
            GalleryWidget(title: "Calories, over the goal", size: GallerySize.small) {
                MacroWidgetContent(snapshot: GalleryData.over, metric: .calories, family: .systemSmall, tone: tone)
            }
        }
        HStack(spacing: 16) {
            GalleryWidget(title: "Protein", size: GallerySize.small) {
                MacroWidgetContent(snapshot: GalleryData.today, metric: .protein, family: .systemSmall, tone: tone)
            }
            GalleryWidget(title: "Weight", size: GallerySize.small) {
                QuickWeightContent(snapshot: GalleryData.today, tone: tone)
            }
        }
        HStack(spacing: 16) {
            GalleryWidget(title: "Quick scan", size: GallerySize.small) {
                QuickScanContent(family: .systemSmall, strings: GalleryData.today.strings, tone: tone)
            }
            GalleryWidget(title: "Quick add", size: GallerySize.small) {
                QuickAddContent(
                    foods: GalleryData.foods,
                    mealType: nil,
                    family: .systemSmall,
                    strings: GalleryData.today.strings,
                    tone: tone
                )
            }
        }
    }
}

private struct WidgetGalleryMedium: View {
    private let tone = WidgetTone()

    var body: some View {
        GalleryWidget(title: "Macros", size: GallerySize.medium) {
            MacroSummaryContent(snapshot: GalleryData.today, tone: tone)
        }
        GalleryWidget(title: "Macros (iPhone SE), over the goal", size: GallerySize.mediumSE) {
            MacroSummaryContent(snapshot: GalleryData.over, tone: tone)
        }
        GalleryWidget(title: "Favorites", size: GallerySize.medium) {
            FavoritesContent(foods: GalleryData.foods, strings: GalleryData.today.strings, tone: tone)
        }
        GalleryWidget(title: "Quick add", size: GallerySize.medium) {
            QuickAddContent(
                foods: GalleryData.foods,
                mealType: nil,
                family: .systemMedium,
                strings: GalleryData.today.strings,
                tone: tone
            )
        }
    }
}

private struct WidgetGalleryLarge: View {
    var body: some View {
        GalleryWidget(title: "Day overview (6.9-inch)", size: GallerySize.large) {
            DayOverviewContent(snapshot: GalleryData.today, tone: WidgetTone())
        }
        GalleryWidget(title: "Day overview (iPhone SE), over the goal, a custom meal", size: GallerySize.largeSE) {
            DayOverviewContent(snapshot: GalleryData.over, tone: WidgetTone())
        }
    }
}

/// The Lock Screen families and the tinted Home Screen, drawn with the
/// monochrome tone on a dark backdrop. The system's vibrant and accented
/// treatment itself is not applied.
private struct WidgetGalleryLock: View {
    private let tone = WidgetTone(fullColor: false)

    var body: some View {
        HStack(spacing: 12) {
            circular("Calories") {
                MacroWidgetContent(snapshot: GalleryData.today, metric: .calories, family: .accessoryCircular, tone: tone)
            }
            circular("Over") {
                MacroWidgetContent(snapshot: GalleryData.over, metric: .calories, family: .accessoryCircular, tone: tone)
            }
            circular("Protein") {
                MacroWidgetContent(snapshot: GalleryData.today, metric: .protein, family: .accessoryCircular, tone: tone)
            }
            circular("Scan") {
                QuickScanContent(family: .accessoryCircular, strings: GalleryData.today.strings, tone: tone)
            }
        }
        GalleryWidget(title: "Inline", size: CGSize(width: 260, height: 24), margins: 0, ground: false) {
            MacroWidgetContent(snapshot: GalleryData.today, metric: .calories, family: .accessoryInline, tone: tone)
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(.primary)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        HStack(spacing: 16) {
            GalleryWidget(title: "Calories, tinted", size: GallerySize.small, ground: false) {
                MacroWidgetContent(snapshot: GalleryData.today, metric: .calories, family: .systemSmall, tone: tone)
            }
            GalleryWidget(title: "Quick scan, tinted", size: GallerySize.small, ground: false) {
                QuickScanContent(family: .systemSmall, strings: GalleryData.today.strings, tone: tone)
            }
        }
        GalleryWidget(title: "Day overview, tinted", size: GallerySize.largeSE, ground: false) {
            DayOverviewContent(snapshot: GalleryData.today, tone: tone)
        }
    }

    private func circular<C: View>(_ title: String, @ViewBuilder content: () -> C) -> some View {
        GalleryWidget(title: title, size: GallerySize.circular, margins: 0, ground: false) {
            content()
        }
    }
}

/// The fasting Live Activity: the Lock Screen banner on the Ledger ground, the
/// Dynamic Island's compact, minimal and expanded presentations on black, and
/// the Apple Watch Smart Stack card.
private struct WidgetGalleryActivity: View {
    private var strings: WidgetStrings {
        GalleryData.today.strings
    }

    var body: some View {
        GalleryWidget(title: "Lock Screen", size: CGSize(width: 364, height: 160), margins: 0) {
            FastingBannerView(state: GalleryData.fast, strings: strings)
        }
        HStack(alignment: .bottom, spacing: 16) {
            GalleryIsland(title: "Compact", size: CGSize(width: 250, height: 37)) {
                HStack {
                    FastingIslandGlyph(strings: strings)
                    Spacer()
                    FastingIslandRing(state: GalleryData.fast)
                        .frame(width: 22, height: 22)
                }
                .padding(.horizontal, 12)
            }
            GalleryIsland(title: "Minimal", size: CGSize(width: 37, height: 37)) {
                FastingIslandRing(state: GalleryData.fast)
                    .frame(width: 22, height: 22)
            }
        }
        GalleryIsland(title: "Expanded", size: CGSize(width: 364, height: 170)) {
            VStack(spacing: 8) {
                HStack(alignment: .top) {
                    FastingIslandElapsed(state: GalleryData.fast, strings: strings)
                    Spacer()
                    FastingIslandRemaining(state: GalleryData.fast, strings: strings)
                }
                FastingIslandBottom(state: GalleryData.fast, strings: strings)
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 14)
        }
        GalleryIsland(title: "Apple Watch Smart Stack", size: CGSize(width: 184, height: 84), radius: 20) {
            FastingSmartStackView(state: GalleryData.fast, strings: strings)
                .padding(8)
        }
    }
}

/// A Dynamic Island (or Smart Stack card) shape: always black, the dark tokens.
private struct GalleryIsland<Content: View>: View {
    let title: String
    let size: CGSize
    var radius: CGFloat?
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(verbatim: title)
                .font(.system(size: 10, weight: .medium))
                .foregroundStyle(Ledger.secondary)
            content
                .frame(width: size.width, height: size.height)
                .background(Color.black, in: RoundedRectangle(cornerRadius: radius ?? size.height / 2, style: .continuous))
                .environment(\.colorScheme, .dark)
                .allowsHitTesting(false)
        }
    }
}

#endif
