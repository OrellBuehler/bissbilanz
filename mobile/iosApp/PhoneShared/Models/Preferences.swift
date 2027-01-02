import Foundation

/// The widget booleans, names and types mirror the server's preferences response
/// schema (src/lib/server/validation/responses/preferences.ts) field-for-field.
/// `summary`, `daylog` and `streaks` are NOT toggles — they are `widgetOrder`
/// section keys server-side, so there are no `showSummary/DayLog/StreakWidget`
/// columns. Keep this in sync with the server contract: a field iOS marks
/// required but the server omits makes the whole response fail to decode.
struct Preferences: Codable, Equatable {
    let showChartWidget: Bool
    let showFavoritesWidget: Bool
    let showSupplementsWidget: Bool
    let showWeightWidget: Bool
    let showMealBreakdownWidget: Bool
    let showTopFoodsWidget: Bool
    let showSleepWidget: Bool
    /// `var` with a default like `biologicalSex`/`waterGoalMl` below: a cached
    /// row written by a version of the app that predates these two widgets
    /// lacks the keys entirely, and the custom decode in the extension below
    /// falls back to `true` rather than failing the whole object.
    var showFastingWidget: Bool = true
    /// Legacy toggle, kept in sync server-side as the OR of the three below;
    /// display decisions use `showWaterWidget`/`showActivityWidget`/
    /// `showNotesWidget`.
    var showDayPropertiesWidget: Bool = true
    /// The three day-properties cards, split out of `showDayPropertiesWidget`.
    /// A cached row or local-mode JSON that predates them decodes each from
    /// the legacy toggle (then `true`), see the custom decode below.
    var showWaterWidget: Bool = true
    var showActivityWidget: Bool = true
    var showNotesWidget: Bool = true
    /// Same "cached row predates this widget" fallback as the two above.
    var showRecipeSuggestionsWidget: Bool = true
    /// Whether Today may ask "How was it?" (`showsRatingPrompt`). Nil on a
    /// cached row or an older server that predates it, and in Local mode until
    /// it is switched.
    var showRatingPromptWidget: Bool? = nil
    let widgetOrder: [String]
    let startPage: String
    let favoriteTapAction: String
    let favoriteMealAssignmentMode: String
    let visibleNutrients: [String]
    /// `"male"`, `"female"` or nil ("not set") — the server's own spelling.
    /// Feeds the nutrient-gap analytics' reference intakes. Optional and `var`
    /// with a default so a response (or cached row) that omits it still
    /// decodes, and existing memberwise call sites keep compiling.
    var biologicalSex: String? = nil
    let locale: String?
    let timeZone: String?
    /// Daily water goal in ml (server default 2000, min 250, max 10000). Like
    /// `biologicalSex`, optional and `var` with a default so a cached row from
    /// before this field existed still decodes instead of failing the whole
    /// object, and existing memberwise call sites keep compiling. Callers read
    /// `waterGoalMl ?? 2000`.
    var waterGoalMl: Int? = nil
    /// Whether a day's calorie/macro goals are raised by its Apple Health/Health
    /// Connect activity calories (see `adjustGoalsForActivity`). `var` with a
    /// default like `showFastingWidget` above so a cached row or server
    /// response from before this field existed still decodes as "off".
    var activityGoalAdjustment: Bool = false
    /// Percent (0-100) of a day's activity calories credited back to the
    /// goal when `activityGoalAdjustment` is on. `var` with a default like
    /// `activityGoalAdjustment` above.
    var activityCreditPercent: Int = 100
    /// Who processes queued `AiTask`s: `aiTaskProcessorAssistant` (the MCP
    /// assistant, the original and still the server default) or
    /// `aiTaskProcessorDevice` (this iPhone, via `AiTaskProcessor`). `var`
    /// with a default like `activityGoalAdjustment` above so a cached row or
    /// server response from before this field existed still decodes as the
    /// server's own default.
    var aiTaskProcessor: String = Preferences.aiTaskProcessorAssistant
    /// Whether a device-processed task is logged automatically (`true`) or
    /// held for the user to review first (`false`, the default — matches the
    /// server default). Meaningless when `aiTaskProcessor` is the assistant.
    var aiTaskAutoLog: Bool = false
    /// The real processor, including values the legacy `aiTaskProcessor`
    /// enum cannot express (`"claude"`; the server reads `"assistant"` there).
    /// A free string because the server's set of kinds is extensible — read
    /// it through `effectiveAiTaskProcessor`, never directly. Nil on a cached
    /// row or an older server that predates it.
    var aiTaskProcessorKind: String? = nil
    /// Today's big number: `remaining`, `eaten` or `budget`, an extensible
    /// string read through `TodayHeroFigure(stored:)`. Nil on a cached row or
    /// an older server that predates it, which reads as `remaining`.
    var todayHeroFigure: String? = nil
    var nutrientReferenceSet: String? = nil
    var customNutrientReferences: [String: Double]? = nil
    /// The workout module. Nil on a server that has none (and on an older cached row), so it
    /// is only offered when the field is there; in Local mode nil means off.
    var trainingEnabled: Bool? = nil
    /// The card with the workouts of the day on Today, shown only while the module is on.
    var showTrainingWidget: Bool? = nil
    /// Read through `EffortPrompt(stored:)` and `EffortScale(stored:)`.
    var effortPrompt: String? = nil
    var effortScale: String? = nil
    /// Ids of the muscle groups the app leaves out; nil is the default set.
    var hiddenMuscles: [String]? = nil
    /// The optional hints that are on; nil is the default set.
    var trainingNotes: [String]? = nil
    /// What the assistant chat may do without asking (`ChatApproval`). Nil on
    /// a server that does not have the switches yet.
    var chatAutoApproveAll: Bool? = nil
    var chatAutoApproveDiaryDeletes: Bool? = nil
    var chatAutoApproveLibraryDeletes: Bool? = nil
    var chatAutoApproveLibraryChanges: Bool? = nil
    var chatAutoApproveBulkChanges: Bool? = nil
    var chatAutoApprovePreferences: Bool? = nil

    var showsRatingPrompt: Bool {
        showRatingPromptWidget ?? true
    }

    static let aiTaskProcessorAssistant = "assistant"
    static let aiTaskProcessorDevice = "device"
    static let aiTaskProcessorClaude = "claude"

    /// The processor the user actually chose: the kind when it is one this
    /// build knows, otherwise the legacy field. An unknown future kind falls
    /// back to the legacy value so it can never route work to this device.
    var effectiveAiTaskProcessor: String {
        Preferences.effectiveAiTaskProcessor(kind: aiTaskProcessorKind, legacy: aiTaskProcessor)
    }

    static func effectiveAiTaskProcessor(kind: String?, legacy: String) -> String {
        let known = [aiTaskProcessorAssistant, aiTaskProcessorDevice, aiTaskProcessorClaude]
        guard let kind, known.contains(kind) else { return legacy }
        return kind
    }

    /// What the server's legacy `aiTaskProcessor` field reads for a stored kind.
    static func legacyAiTaskProcessor(forKind kind: String) -> String {
        kind == aiTaskProcessorClaude ? aiTaskProcessorAssistant : kind
    }

    static let defaults = Preferences(
        showChartWidget: true,
        showFavoritesWidget: true,
        showSupplementsWidget: true,
        showWeightWidget: true,
        showMealBreakdownWidget: true,
        showTopFoodsWidget: true,
        showSleepWidget: true,
        showFastingWidget: true,
        showDayPropertiesWidget: true,
        showWaterWidget: true,
        showActivityWidget: true,
        showNotesWidget: true,
        showRecipeSuggestionsWidget: true,
        widgetOrder: [],
        startPage: "dashboard",
        favoriteTapAction: "instant",
        favoriteMealAssignmentMode: "time_based",
        visibleNutrients: [],
        biologicalSex: nil,
        locale: nil,
        timeZone: "UTC",
        waterGoalMl: nil,
        activityGoalAdjustment: false,
        activityCreditPercent: 50,
        aiTaskProcessor: aiTaskProcessorAssistant,
        aiTaskAutoLog: false,
        aiTaskProcessorKind: nil,
        todayHeroFigure: nil,
        nutrientReferenceSet: nil,
        customNutrientReferences: nil
    )
}

/// Which number leads Today, from the account's `todayHeroFigure`. Matched
/// exactly: anything else (absent, unknown, other casing, empty) is `remaining`.
enum TodayHeroFigure: String, CaseIterable, Sendable {
    case remaining
    case eaten
    case budget

    init(stored: String?) {
        self = stored.flatMap(Self.init(rawValue:)) ?? .remaining
    }
}

enum NutrientReferenceSet: String, CaseIterable, Sendable {
    case us
    case ch
    case custom

    init(stored: String?) {
        self = stored.flatMap(Self.init(rawValue:)) ?? .us
    }
}

struct LenientNumberMap: Decodable {
    let values: [String: Double]

    private struct Key: CodingKey {
        let stringValue: String
        var intValue: Int? { nil }

        init(stringValue: String) {
            self.stringValue = stringValue
        }

        init?(intValue _: Int) {
            return nil
        }
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: Key.self)
        var values: [String: Double] = [:]
        for key in container.allKeys {
            if let value = try? container.decode(Double.self, forKey: key), value.isFinite {
                values[key.stringValue] = value
            }
        }
        self.values = values
    }

    static func decode<K: CodingKey>(_ container: KeyedDecodingContainer<K>, forKey key: K) -> [String: Double]? {
        (try? container.decodeIfPresent(LenientNumberMap.self, forKey: key))?.values
    }
}

/// Declared in an extension so the memberwise initializer survives (see
/// `PreferencesUpdate` below for the same trick). Needed only so
/// `showFastingWidget`/`showDayPropertiesWidget` can default to `true` when a
/// cached row or server response omits them — every other field keeps the
/// exact required/optional shape the compiler would have synthesized anyway.
extension Preferences {
    private enum CodingKeys: String, CodingKey {
        case showChartWidget, showFavoritesWidget, showSupplementsWidget, showWeightWidget
        case showMealBreakdownWidget, showTopFoodsWidget, showSleepWidget
        case showFastingWidget, showDayPropertiesWidget, showRecipeSuggestionsWidget
        case showWaterWidget, showActivityWidget, showNotesWidget, showRatingPromptWidget
        case widgetOrder, startPage, favoriteTapAction, favoriteMealAssignmentMode
        case visibleNutrients, biologicalSex, locale, timeZone, waterGoalMl
        case activityGoalAdjustment, activityCreditPercent
        case aiTaskProcessor, aiTaskAutoLog, aiTaskProcessorKind, todayHeroFigure
        case nutrientReferenceSet, customNutrientReferences
        case trainingEnabled, showTrainingWidget, effortPrompt, effortScale, hiddenMuscles, trainingNotes
        case chatAutoApproveAll, chatAutoApproveDiaryDeletes, chatAutoApproveLibraryDeletes
        case chatAutoApproveLibraryChanges, chatAutoApproveBulkChanges, chatAutoApprovePreferences
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        showChartWidget = try container.decode(Bool.self, forKey: .showChartWidget)
        showFavoritesWidget = try container.decode(Bool.self, forKey: .showFavoritesWidget)
        showSupplementsWidget = try container.decode(Bool.self, forKey: .showSupplementsWidget)
        showWeightWidget = try container.decode(Bool.self, forKey: .showWeightWidget)
        showMealBreakdownWidget = try container.decode(Bool.self, forKey: .showMealBreakdownWidget)
        showTopFoodsWidget = try container.decode(Bool.self, forKey: .showTopFoodsWidget)
        showSleepWidget = try container.decode(Bool.self, forKey: .showSleepWidget)
        showFastingWidget = try container.decodeIfPresent(Bool.self, forKey: .showFastingWidget) ?? true
        showDayPropertiesWidget = try container.decodeIfPresent(Bool.self, forKey: .showDayPropertiesWidget) ?? true
        showWaterWidget = try container.decodeIfPresent(Bool.self, forKey: .showWaterWidget)
            ?? showDayPropertiesWidget
        showActivityWidget = try container.decodeIfPresent(Bool.self, forKey: .showActivityWidget)
            ?? showDayPropertiesWidget
        showNotesWidget = try container.decodeIfPresent(Bool.self, forKey: .showNotesWidget)
            ?? showDayPropertiesWidget
        showRecipeSuggestionsWidget =
            try container.decodeIfPresent(Bool.self, forKey: .showRecipeSuggestionsWidget) ?? true
        showRatingPromptWidget = try container.decodeIfPresent(Bool.self, forKey: .showRatingPromptWidget)
        widgetOrder = try container.decode([String].self, forKey: .widgetOrder)
        startPage = try container.decode(String.self, forKey: .startPage)
        favoriteTapAction = try container.decode(String.self, forKey: .favoriteTapAction)
        favoriteMealAssignmentMode = try container.decode(String.self, forKey: .favoriteMealAssignmentMode)
        visibleNutrients = try container.decode([String].self, forKey: .visibleNutrients)
        biologicalSex = try container.decodeIfPresent(String.self, forKey: .biologicalSex)
        locale = try container.decodeIfPresent(String.self, forKey: .locale)
        timeZone = try container.decodeIfPresent(String.self, forKey: .timeZone)
        waterGoalMl = try container.decodeIfPresent(Int.self, forKey: .waterGoalMl)
        activityGoalAdjustment = try container.decodeIfPresent(Bool.self, forKey: .activityGoalAdjustment) ?? false
        activityCreditPercent = try container.decodeIfPresent(Int.self, forKey: .activityCreditPercent) ?? 100
        aiTaskProcessor = try container.decodeIfPresent(String.self, forKey: .aiTaskProcessor)
            ?? Preferences.aiTaskProcessorAssistant
        aiTaskAutoLog = try container.decodeIfPresent(Bool.self, forKey: .aiTaskAutoLog) ?? false
        aiTaskProcessorKind = try container.decodeIfPresent(String.self, forKey: .aiTaskProcessorKind)
        todayHeroFigure = try container.decodeIfPresent(String.self, forKey: .todayHeroFigure)
        nutrientReferenceSet = try? container.decodeIfPresent(String.self, forKey: .nutrientReferenceSet)
        customNutrientReferences = LenientNumberMap.decode(container, forKey: .customNutrientReferences)
        trainingEnabled = try container.decodeIfPresent(Bool.self, forKey: .trainingEnabled)
        showTrainingWidget = try container.decodeIfPresent(Bool.self, forKey: .showTrainingWidget)
        effortPrompt = try container.decodeIfPresent(String.self, forKey: .effortPrompt)
        effortScale = try container.decodeIfPresent(String.self, forKey: .effortScale)
        hiddenMuscles = try container.decodeIfPresent([String].self, forKey: .hiddenMuscles)
        trainingNotes = try container.decodeIfPresent([String].self, forKey: .trainingNotes)
        chatAutoApproveAll = try container.decodeIfPresent(Bool.self, forKey: .chatAutoApproveAll)
        chatAutoApproveDiaryDeletes = try container.decodeIfPresent(Bool.self, forKey: .chatAutoApproveDiaryDeletes)
        chatAutoApproveLibraryDeletes = try container.decodeIfPresent(Bool.self, forKey: .chatAutoApproveLibraryDeletes)
        chatAutoApproveLibraryChanges = try container.decodeIfPresent(Bool.self, forKey: .chatAutoApproveLibraryChanges)
        chatAutoApproveBulkChanges = try container.decodeIfPresent(Bool.self, forKey: .chatAutoApproveBulkChanges)
        chatAutoApprovePreferences = try container.decodeIfPresent(Bool.self, forKey: .chatAutoApprovePreferences)
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(showChartWidget, forKey: .showChartWidget)
        try container.encode(showFavoritesWidget, forKey: .showFavoritesWidget)
        try container.encode(showSupplementsWidget, forKey: .showSupplementsWidget)
        try container.encode(showWeightWidget, forKey: .showWeightWidget)
        try container.encode(showMealBreakdownWidget, forKey: .showMealBreakdownWidget)
        try container.encode(showTopFoodsWidget, forKey: .showTopFoodsWidget)
        try container.encode(showSleepWidget, forKey: .showSleepWidget)
        try container.encode(showFastingWidget, forKey: .showFastingWidget)
        try container.encode(showDayPropertiesWidget, forKey: .showDayPropertiesWidget)
        try container.encode(showWaterWidget, forKey: .showWaterWidget)
        try container.encode(showActivityWidget, forKey: .showActivityWidget)
        try container.encode(showNotesWidget, forKey: .showNotesWidget)
        try container.encode(showRecipeSuggestionsWidget, forKey: .showRecipeSuggestionsWidget)
        try container.encodeIfPresent(showRatingPromptWidget, forKey: .showRatingPromptWidget)
        try container.encode(widgetOrder, forKey: .widgetOrder)
        try container.encode(startPage, forKey: .startPage)
        try container.encode(favoriteTapAction, forKey: .favoriteTapAction)
        try container.encode(favoriteMealAssignmentMode, forKey: .favoriteMealAssignmentMode)
        try container.encode(visibleNutrients, forKey: .visibleNutrients)
        try container.encodeIfPresent(biologicalSex, forKey: .biologicalSex)
        try container.encodeIfPresent(locale, forKey: .locale)
        try container.encodeIfPresent(timeZone, forKey: .timeZone)
        try container.encodeIfPresent(waterGoalMl, forKey: .waterGoalMl)
        try container.encode(activityGoalAdjustment, forKey: .activityGoalAdjustment)
        try container.encode(activityCreditPercent, forKey: .activityCreditPercent)
        try container.encode(aiTaskProcessor, forKey: .aiTaskProcessor)
        try container.encode(aiTaskAutoLog, forKey: .aiTaskAutoLog)
        try container.encodeIfPresent(aiTaskProcessorKind, forKey: .aiTaskProcessorKind)
        try container.encodeIfPresent(todayHeroFigure, forKey: .todayHeroFigure)
        try container.encodeIfPresent(nutrientReferenceSet, forKey: .nutrientReferenceSet)
        try container.encodeIfPresent(customNutrientReferences, forKey: .customNutrientReferences)
        try container.encodeIfPresent(trainingEnabled, forKey: .trainingEnabled)
        try container.encodeIfPresent(showTrainingWidget, forKey: .showTrainingWidget)
        try container.encodeIfPresent(effortPrompt, forKey: .effortPrompt)
        try container.encodeIfPresent(effortScale, forKey: .effortScale)
        try container.encodeIfPresent(hiddenMuscles, forKey: .hiddenMuscles)
        try container.encodeIfPresent(trainingNotes, forKey: .trainingNotes)
        try container.encodeIfPresent(chatAutoApproveAll, forKey: .chatAutoApproveAll)
        try container.encodeIfPresent(chatAutoApproveDiaryDeletes, forKey: .chatAutoApproveDiaryDeletes)
        try container.encodeIfPresent(chatAutoApproveLibraryDeletes, forKey: .chatAutoApproveLibraryDeletes)
        try container.encodeIfPresent(chatAutoApproveLibraryChanges, forKey: .chatAutoApproveLibraryChanges)
        try container.encodeIfPresent(chatAutoApproveBulkChanges, forKey: .chatAutoApproveBulkChanges)
        try container.encodeIfPresent(chatAutoApprovePreferences, forKey: .chatAutoApprovePreferences)
    }
}

/// The server wraps the preferences body as `{ preferences: {...} }` on both GET
/// and PATCH; decode this envelope, not a bare `Preferences`. `claude` is on
/// GET only — a PATCH response omits it, so callers keep the last GET's value.
struct PreferencesResponse: Codable {
    let preferences: Preferences
    var claude: ClaudeCapability?
}

/// Whether the server would run Claude for this user right now, and how much
/// of their monthly budget is left in USD (only sent while available).
struct ClaudeCapability: Codable, Equatable, Sendable {
    var available: Bool
    var remainingBudgetUsd: Double?
    /// Whether the assistant chat takes a message now. Sent on GET only, and
    /// absent from servers older than the chat.
    var chat: ChatCapability?

    init(available: Bool, remainingBudgetUsd: Double? = nil, chat: ChatCapability? = nil) {
        self.available = available
        self.remainingBudgetUsd = remainingBudgetUsd
        self.chat = chat
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        available = try container.decodeIfPresent(Bool.self, forKey: .available) ?? false
        remainingBudgetUsd = try container.decodeIfPresent(Double.self, forKey: .remainingBudgetUsd)
        chat = try container.decodeIfPresent(ChatCapability.self, forKey: .chat)
    }
}

/// Whether the assistant chat can take a message now. It needs more budget
/// headroom than an AI task, so it can be unavailable while Claude is not.
/// `blockedReason` is an extensible string, absent while available.
struct ChatCapability: Codable, Equatable, Sendable {
    var available: Bool
    var blockedReason: String?
    var remainingBudgetUsd: Double?
    /// Messages can be sent while the assistant is still answering. Absent on
    /// older servers and while chat is unavailable.
    var queue: Bool?

    init(available: Bool, blockedReason: String? = nil, remainingBudgetUsd: Double? = nil, queue: Bool? = nil) {
        self.available = available
        self.blockedReason = blockedReason
        self.remainingBudgetUsd = remainingBudgetUsd
        self.queue = queue
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        available = try container.decodeIfPresent(Bool.self, forKey: .available) ?? false
        blockedReason = try container.decodeIfPresent(String.self, forKey: .blockedReason)
        remainingBudgetUsd = try container.decodeIfPresent(Double.self, forKey: .remainingBudgetUsd)
        queue = try container.decodeIfPresent(Bool.self, forKey: .queue)
    }
}

/// How the processor picker treats Claude, derived from the stored choice and
/// the last-known capability. Pure so it can be tested without a view.
enum ClaudeProcessorOption: Equatable {
    /// Not offered: Claude is unavailable and not the stored choice.
    case hidden
    /// Offered and selectable.
    case selectable
    /// The stored choice, but the server will not run it right now: shown as
    /// a disabled row with an explanation.
    case unavailable

    static func resolve(effective: String, capability: ClaudeCapability?) -> ClaudeProcessorOption {
        if capability?.available == true { return .selectable }
        return effective == Preferences.aiTaskProcessorClaude ? .unavailable : .hidden
    }

    /// Claude will actually process queued tasks: chosen and available.
    static func isActive(effective: String, capability: ClaudeCapability?) -> Bool {
        effective == Preferences.aiTaskProcessorClaude && capability?.available == true
    }
}

struct PreferencesUpdate: Codable {
    var showChartWidget: Bool?
    var showFavoritesWidget: Bool?
    var showSupplementsWidget: Bool?
    var showWeightWidget: Bool?
    var showMealBreakdownWidget: Bool?
    var showTopFoodsWidget: Bool?
    var showSleepWidget: Bool?
    var showFastingWidget: Bool?
    var showDayPropertiesWidget: Bool?
    var showWaterWidget: Bool?
    var showActivityWidget: Bool?
    var showNotesWidget: Bool?
    var showRecipeSuggestionsWidget: Bool?
    var showRatingPromptWidget: Bool?
    var widgetOrder: [String]?
    var startPage: String?
    var favoriteTapAction: String?
    var favoriteMealAssignmentMode: String?
    var visibleNutrients: [String]?
    /// Double optional like `EntryUpdate.notes`: the server only writes the
    /// column when the key is present, so "not set" has to travel as an
    /// explicit null. `nil` omits it, `.some(nil)` clears it.
    var biologicalSex: String??
    var locale: String?
    var timeZone: String?
    var favoriteMealTimeframes: [FavoriteMealTimeframe]?
    var waterGoalMl: Int?
    var activityGoalAdjustment: Bool?
    var activityCreditPercent: Int?
    var aiTaskProcessor: String?
    var aiTaskAutoLog: Bool?
    var todayHeroFigure: String?
    var nutrientReferenceSet: String?
    var customNutrientReferences: [String: Double]??
    var trainingEnabled: Bool?
    var showTrainingWidget: Bool?
    var effortPrompt: String?
    var effortScale: String?
    var hiddenMuscles: [String]?
    var trainingNotes: [String]?
    var chatAutoApproveAll: Bool?
    var chatAutoApproveDiaryDeletes: Bool?
    var chatAutoApproveLibraryDeletes: Bool?
    var chatAutoApproveLibraryChanges: Bool?
    var chatAutoApproveBulkChanges: Bool?
    var chatAutoApprovePreferences: Bool?
}

/// Declared in an extension so the memberwise initializer survives.
extension PreferencesUpdate {
    private enum CodingKeys: String, CodingKey {
        case showChartWidget, showFavoritesWidget, showSupplementsWidget, showWeightWidget
        case showMealBreakdownWidget, showTopFoodsWidget, showSleepWidget
        case showFastingWidget, showDayPropertiesWidget, showRecipeSuggestionsWidget
        case showWaterWidget, showActivityWidget, showNotesWidget, showRatingPromptWidget
        case widgetOrder, startPage, favoriteTapAction, favoriteMealAssignmentMode
        case visibleNutrients, biologicalSex, locale, timeZone, favoriteMealTimeframes, waterGoalMl
        case activityGoalAdjustment, activityCreditPercent
        case aiTaskProcessor, aiTaskAutoLog, todayHeroFigure
        case nutrientReferenceSet, customNutrientReferences
        case trainingEnabled, showTrainingWidget, effortPrompt, effortScale, hiddenMuscles, trainingNotes
        case chatAutoApproveAll, chatAutoApproveDiaryDeletes, chatAutoApproveLibraryDeletes
        case chatAutoApproveLibraryChanges, chatAutoApproveBulkChanges, chatAutoApprovePreferences
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        showChartWidget = try container.decodeIfPresent(Bool.self, forKey: .showChartWidget)
        showFavoritesWidget = try container.decodeIfPresent(Bool.self, forKey: .showFavoritesWidget)
        showSupplementsWidget = try container.decodeIfPresent(Bool.self, forKey: .showSupplementsWidget)
        showWeightWidget = try container.decodeIfPresent(Bool.self, forKey: .showWeightWidget)
        showMealBreakdownWidget = try container.decodeIfPresent(Bool.self, forKey: .showMealBreakdownWidget)
        showTopFoodsWidget = try container.decodeIfPresent(Bool.self, forKey: .showTopFoodsWidget)
        showSleepWidget = try container.decodeIfPresent(Bool.self, forKey: .showSleepWidget)
        showFastingWidget = try container.decodeIfPresent(Bool.self, forKey: .showFastingWidget)
        showDayPropertiesWidget = try container.decodeIfPresent(Bool.self, forKey: .showDayPropertiesWidget)
        showWaterWidget = try container.decodeIfPresent(Bool.self, forKey: .showWaterWidget)
        showActivityWidget = try container.decodeIfPresent(Bool.self, forKey: .showActivityWidget)
        showNotesWidget = try container.decodeIfPresent(Bool.self, forKey: .showNotesWidget)
        showRecipeSuggestionsWidget = try container.decodeIfPresent(Bool.self, forKey: .showRecipeSuggestionsWidget)
        showRatingPromptWidget = try container.decodeIfPresent(Bool.self, forKey: .showRatingPromptWidget)
        widgetOrder = try container.decodeIfPresent([String].self, forKey: .widgetOrder)
        startPage = try container.decodeIfPresent(String.self, forKey: .startPage)
        favoriteTapAction = try container.decodeIfPresent(String.self, forKey: .favoriteTapAction)
        favoriteMealAssignmentMode = try container.decodeIfPresent(String.self, forKey: .favoriteMealAssignmentMode)
        visibleNutrients = try container.decodeIfPresent([String].self, forKey: .visibleNutrients)
        biologicalSex = try container.decodeNullable(String.self, forKey: .biologicalSex)
        locale = try container.decodeIfPresent(String.self, forKey: .locale)
        timeZone = try container.decodeIfPresent(String.self, forKey: .timeZone)
        favoriteMealTimeframes = try container.decodeIfPresent(
            [FavoriteMealTimeframe].self,
            forKey: .favoriteMealTimeframes
        )
        waterGoalMl = try container.decodeIfPresent(Int.self, forKey: .waterGoalMl)
        activityGoalAdjustment = try container.decodeIfPresent(Bool.self, forKey: .activityGoalAdjustment)
        activityCreditPercent = try container.decodeIfPresent(Int.self, forKey: .activityCreditPercent)
        aiTaskProcessor = try container.decodeIfPresent(String.self, forKey: .aiTaskProcessor)
        aiTaskAutoLog = try container.decodeIfPresent(Bool.self, forKey: .aiTaskAutoLog)
        todayHeroFigure = try container.decodeIfPresent(String.self, forKey: .todayHeroFigure)
        nutrientReferenceSet = try container.decodeIfPresent(String.self, forKey: .nutrientReferenceSet)
        customNutrientReferences = try container.decodeNullable(
            [String: Double].self,
            forKey: .customNutrientReferences
        )
        trainingEnabled = try container.decodeIfPresent(Bool.self, forKey: .trainingEnabled)
        showTrainingWidget = try container.decodeIfPresent(Bool.self, forKey: .showTrainingWidget)
        effortPrompt = try container.decodeIfPresent(String.self, forKey: .effortPrompt)
        effortScale = try container.decodeIfPresent(String.self, forKey: .effortScale)
        hiddenMuscles = try container.decodeIfPresent([String].self, forKey: .hiddenMuscles)
        trainingNotes = try container.decodeIfPresent([String].self, forKey: .trainingNotes)
        chatAutoApproveAll = try container.decodeIfPresent(Bool.self, forKey: .chatAutoApproveAll)
        chatAutoApproveDiaryDeletes = try container.decodeIfPresent(Bool.self, forKey: .chatAutoApproveDiaryDeletes)
        chatAutoApproveLibraryDeletes = try container.decodeIfPresent(Bool.self, forKey: .chatAutoApproveLibraryDeletes)
        chatAutoApproveLibraryChanges = try container.decodeIfPresent(Bool.self, forKey: .chatAutoApproveLibraryChanges)
        chatAutoApproveBulkChanges = try container.decodeIfPresent(Bool.self, forKey: .chatAutoApproveBulkChanges)
        chatAutoApprovePreferences = try container.decodeIfPresent(Bool.self, forKey: .chatAutoApprovePreferences)
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encodeIfPresent(showChartWidget, forKey: .showChartWidget)
        try container.encodeIfPresent(showFavoritesWidget, forKey: .showFavoritesWidget)
        try container.encodeIfPresent(showSupplementsWidget, forKey: .showSupplementsWidget)
        try container.encodeIfPresent(showWeightWidget, forKey: .showWeightWidget)
        try container.encodeIfPresent(showMealBreakdownWidget, forKey: .showMealBreakdownWidget)
        try container.encodeIfPresent(showTopFoodsWidget, forKey: .showTopFoodsWidget)
        try container.encodeIfPresent(showSleepWidget, forKey: .showSleepWidget)
        try container.encodeIfPresent(showFastingWidget, forKey: .showFastingWidget)
        try container.encodeIfPresent(showDayPropertiesWidget, forKey: .showDayPropertiesWidget)
        try container.encodeIfPresent(showWaterWidget, forKey: .showWaterWidget)
        try container.encodeIfPresent(showActivityWidget, forKey: .showActivityWidget)
        try container.encodeIfPresent(showNotesWidget, forKey: .showNotesWidget)
        try container.encodeIfPresent(showRecipeSuggestionsWidget, forKey: .showRecipeSuggestionsWidget)
        try container.encodeIfPresent(showRatingPromptWidget, forKey: .showRatingPromptWidget)
        try container.encodeIfPresent(widgetOrder, forKey: .widgetOrder)
        try container.encodeIfPresent(startPage, forKey: .startPage)
        try container.encodeIfPresent(favoriteTapAction, forKey: .favoriteTapAction)
        try container.encodeIfPresent(favoriteMealAssignmentMode, forKey: .favoriteMealAssignmentMode)
        try container.encodeIfPresent(visibleNutrients, forKey: .visibleNutrients)
        try container.encodeNullable(biologicalSex, forKey: .biologicalSex)
        try container.encodeIfPresent(locale, forKey: .locale)
        try container.encodeIfPresent(timeZone, forKey: .timeZone)
        try container.encodeIfPresent(favoriteMealTimeframes, forKey: .favoriteMealTimeframes)
        try container.encodeIfPresent(waterGoalMl, forKey: .waterGoalMl)
        try container.encodeIfPresent(activityGoalAdjustment, forKey: .activityGoalAdjustment)
        try container.encodeIfPresent(activityCreditPercent, forKey: .activityCreditPercent)
        try container.encodeIfPresent(aiTaskProcessor, forKey: .aiTaskProcessor)
        try container.encodeIfPresent(aiTaskAutoLog, forKey: .aiTaskAutoLog)
        try container.encodeIfPresent(todayHeroFigure, forKey: .todayHeroFigure)
        try container.encodeIfPresent(nutrientReferenceSet, forKey: .nutrientReferenceSet)
        try container.encodeNullable(customNutrientReferences, forKey: .customNutrientReferences)
        try container.encodeIfPresent(trainingEnabled, forKey: .trainingEnabled)
        try container.encodeIfPresent(showTrainingWidget, forKey: .showTrainingWidget)
        try container.encodeIfPresent(effortPrompt, forKey: .effortPrompt)
        try container.encodeIfPresent(effortScale, forKey: .effortScale)
        try container.encodeIfPresent(hiddenMuscles, forKey: .hiddenMuscles)
        try container.encodeIfPresent(trainingNotes, forKey: .trainingNotes)
        try container.encodeIfPresent(chatAutoApproveAll, forKey: .chatAutoApproveAll)
        try container.encodeIfPresent(chatAutoApproveDiaryDeletes, forKey: .chatAutoApproveDiaryDeletes)
        try container.encodeIfPresent(chatAutoApproveLibraryDeletes, forKey: .chatAutoApproveLibraryDeletes)
        try container.encodeIfPresent(chatAutoApproveLibraryChanges, forKey: .chatAutoApproveLibraryChanges)
        try container.encodeIfPresent(chatAutoApproveBulkChanges, forKey: .chatAutoApproveBulkChanges)
        try container.encodeIfPresent(chatAutoApprovePreferences, forKey: .chatAutoApprovePreferences)
    }
}

struct FavoriteMealTimeframe: Codable {
    let mealType: String
    let startTime: String
    let endTime: String
}

struct MealType: Codable, Identifiable {
    let id: String
    let userId: String
    let name: String
    let sortOrder: Int
    let createdAt: String?
}
