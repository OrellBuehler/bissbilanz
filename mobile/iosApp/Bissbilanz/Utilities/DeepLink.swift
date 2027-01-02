import Foundation
import Observation

/// In-app destinations reachable from outside the app (widgets). The
/// `bissbilanz://callback` host stays reserved for the OIDC redirect and is
/// not parsed here.
enum DeepLink: Equatable, Identifiable {
    case logFood
    case scanner
    case weight
    /// Tapping a sleep logging reminder's body.
    case sleep
    /// Tapping a meal (or unrecognized-kind) logging reminder's body.
    case dashboard
    case food(String)
    case recipe(String)
    /// Tapping a supplement reminder's body.
    case supplements
    /// Tapping a dismissed-AI-task notification's body.
    case aiTasks
    /// Visual Intelligence's "more results" hand-off
    /// (`FoodVisualIntelligenceSearchIntent`) — the food search screen,
    /// prefilled with the best label from what the system saw. An empty
    /// query just opens the search screen.
    case foodSearch(query: String)
    /// The share extension's hand-off (`bissbilanz://chat?share=<batch>`): a
    /// new chat with the shared photos in its composer. Never presented as a
    /// sheet; `DeepLinkRouter.receive` routes it to `chatShare`.
    case chatShare(UUID)

    var id: String {
        switch self {
        case .logFood: "log"
        case .scanner: "scan"
        case .weight: "weight"
        case .sleep: "sleep"
        case .dashboard: "dashboard"
        case let .food(foodId): "food-\(foodId)"
        case let .recipe(recipeId): "recipe-\(recipeId)"
        case .supplements: "supplements"
        case .aiTasks: "ai-tasks"
        case let .foodSearch(query): "food-search-\(query)"
        case let .chatShare(batch): "chat-share-\(batch.uuidString)"
        }
    }

    /// Parses a `bissbilanz://` URL. Returns nil for the auth callback,
    /// plain open-the-app links (`bissbilanz://today`) and anything unknown.
    static func parse(_ url: URL) -> DeepLink? {
        guard url.scheme == "bissbilanz" else { return nil }
        switch url.host {
        case "log":
            return .logFood
        case "scan":
            return .scanner
        case "weight":
            return .weight
        case "food":
            let foodId = url.pathComponents
                .first { $0 != "/" }?
                .removingPercentEncoding
            guard let foodId, !foodId.isEmpty else { return nil }
            return .food(foodId)
        case "recipe":
            let recipeId = url.pathComponents
                .first { $0 != "/" }?
                .removingPercentEncoding
            guard let recipeId, !recipeId.isEmpty else { return nil }
            return .recipe(recipeId)
        case "chat":
            let value = URLComponents(url: url, resolvingAgainstBaseURL: false)?
                .queryItems?
                .first { $0.name == ChatShareInbox.urlQueryName }?
                .value
            guard let value, let batch = ChatShareInbox.batchId(value) else { return nil }
            return .chatShare(batch)
        default:
            return nil
        }
    }

    /// The widgets' plain tap (`bissbilanz://today`): open on the Home tab,
    /// whichever tab the app would otherwise open on.
    static func opensHome(_ url: URL) -> Bool {
        url.scheme == "bissbilanz" && url.host == "today"
    }
}

/// Bridges incoming deep links from the App scene to whichever view presents
/// them (ContentView shows the matching sheet).
@MainActor
@Observable
final class DeepLinkRouter {
    var pending: DeepLink?
    /// Bumped each time a deep-link sheet is dismissed. The sheet is presented
    /// from ContentView, above the tabs, so the dashboard underneath never
    /// sees the log it just collapsed from (widget scan → log → dismiss left
    /// the day stale until a pull-to-refresh). Observing this lets it reload.
    var dismissedCount = 0
    /// A widget tap that should land on Home. Stays set until ContentView
    /// exists to select the tab, so a cold launch gets there too.
    var homeRequested = false
    /// The end of a rest was tapped: `opensWorkoutFromAlerts` shows the running workout.
    var workoutRequested = false
    /// A share extension batch waiting for ContentView to open the chat, which
    /// only exists once the user is signed in or has chosen Local mode.
    var chatShare: UUID?
    @ObservationIgnored private var deliveredChatShares: Set<UUID> = []

    func receive(_ link: DeepLink) {
        if case let .chatShare(batch) = link {
            requestChatShare(batch)
        } else {
            pending = link
        }
    }

    /// The URL and the activation check can both name the same batch; one
    /// that was already delivered is not asked for again.
    func requestChatShare(_ batch: UUID) {
        guard !deliveredChatShares.contains(batch) else { return }
        chatShare = batch
    }

    /// True once per batch.
    func markChatShareDelivered(_ batch: UUID) -> Bool {
        deliveredChatShares.insert(batch).inserted
    }
}
