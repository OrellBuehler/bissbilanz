import AuthenticationServices
import SwiftUI

struct SettingsView: View {
    @Environment(GoalsRepository.self) private var goalsRepository
    @Environment(PreferencesRepository.self) private var preferencesRepository
    // Meal types are server-only — they stay on the direct API.
    @Environment(BissbilanzAPI.self) private var api
    @Environment(AuthManager.self) private var authManager
    @Environment(AppModeManager.self) private var appModeManager
    @Environment(FoodEnrichmentController.self) private var foodEnrichment

    @State private var signInSession: ASWebAuthenticationSession?
    @State private var signInPrompt: SignInPrompt?
    @State private var goals: Goals = .defaults
    @State private var preferences: Preferences = .defaults
    @State private var mealTypes: [MealType] = []
    @State private var isEditingGoals = false
    @State private var showMoveServer = false
    @State private var errorMessage: String?
    @State private var showHelpCenter = false
    @State private var screenshotRoute: SettingsScreenshotRoute?
    @State private var screenshotCover: SettingsScreenshotRoute?
    @State private var screenshotSheet: SettingsScreenshotRoute?

    /// The sections live in their own views (Views/Settings): the whole screen
    /// as one body was a single huge generic type, and building its metadata
    /// overflowed the main thread's stack on first open (TestFlight 1.61.0).
    /// The groups are a plain scroll of ledgers, not a `List`, so every row
    /// carries the Ledger look in both themes.
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: SettingsMetric.groupGap) {
                    LedgerScreenHeader(title: L10n.settings)
                    SettingsAccountStatusSection(onSignIn: { beginSignIn() })
                    SettingsGoalsSection(goals: goals, preferences: $preferences, isEditingGoals: $isEditingGoals)
                    SettingsBiologicalSexSection(preferences: $preferences)
                    SettingsScreenSections()
                    SettingsTrainingSection(preferences: $preferences)
                    SettingsPersonalizationSection(preferences: $preferences, mealTypes: $mealTypes)
                    SettingsIntegrationsSection(preferences: $preferences)
                    SettingsAiProcessingSection(preferences: $preferences)
                    SettingsFoodLabelsSection()
                    SettingsHelpSection(showHelpCenter: $showHelpCenter)
                    SettingsAccountActionsSection(errorMessage: $errorMessage, showMoveServer: $showMoveServer)
                    SettingsSiriSection()
                    SettingsAboutSection()
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.top, 8)
                .padding(.bottom, 32)
            }
            .defaultScrollAnchor(SettingsScreenshotRoute.requested?.scrollAnchor)
            .ledgerScreenBackground()
            .ledgerStatusBarBackground()
            .keyboardDismissable()
            .navigationTitle(L10n.settings)
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(item: $screenshotRoute) { route in
                SettingsScreenshotDestination(route: route, preferences: $preferences)
            }
            .modifier(SettingsScreenshotPresentations(cover: $screenshotCover, sheet: $screenshotSheet))
            .modifier(SettingsPresentations(
                showHelpCenter: $showHelpCenter,
                isEditingGoals: $isEditingGoals,
                showMoveServer: $showMoveServer,
                signInPrompt: $signInPrompt,
                errorMessage: $errorMessage,
                goals: $goals,
                preferences: $preferences
            ))
            .task { await loadData() }
            .task { await foodEnrichment.refreshForSettings() }
        }
    }

    private func beginSignIn() {
        switch SignInPlan.resolve(lastProvider: authManager.lastProvider, isLocalMode: appModeManager.isLocal) {
        case let .web(provider):
            signInSession = SignInFlow.start(authManager: authManager, provider: provider)
        case let .prompt(prompt):
            signInPrompt = prompt
        }
    }

    private func loadData() async {
        goals = goalsRepository.goals() ?? .defaults
        preferences = preferencesRepository.preferences() ?? .defaults
        openScreenshotRoute()

        async let g: Void? = try? goalsRepository.refresh()
        async let p: Void? = try? preferencesRepository.refresh()

        _ = await (g, p)
        // Meal types are server-only — never fetched in Local mode.
        if !appModeManager.isLocal {
            mealTypes = await (try? api.getMealTypes()) ?? []
        }
        goals = goalsRepository.goals() ?? .defaults
        preferences = preferencesRepository.preferences() ?? .defaults
    }

    /// Store screenshot runs only (nil otherwise): open the requested page.
    private func openScreenshotRoute() {
        guard screenshotRoute == nil, let route = SettingsScreenshotRoute.requested else { return }
        if route == .goals {
            isEditingGoals = true
        } else if route == .signIn {
            signInPrompt = .choose
        } else if route.isCover {
            screenshotCover = route
        } else if route.isSheet {
            screenshotSheet = route
        } else if route.isPage {
            screenshotRoute = route
        }
    }
}

/// The sheets and the error alert of the settings list, in one modifier so the
/// list's own type stays shallow.
private struct SettingsPresentations: ViewModifier {
    @Binding var showHelpCenter: Bool
    @Binding var isEditingGoals: Bool
    @Binding var showMoveServer: Bool
    @Binding var signInPrompt: SignInPrompt?
    @Binding var errorMessage: String?
    @Binding var goals: Goals
    @Binding var preferences: Preferences

    func body(content: Content) -> some View {
        content
            .sheet(isPresented: $showHelpCenter) {
                SafariView(url: HelpLink.url())
                    .ignoresSafeArea()
                .ledgerSheet()
            }
            .sheet(isPresented: $isEditingGoals) {
                SettingsGoalsEditor(goals: $goals, preferences: $preferences, errorMessage: $errorMessage)
                    .ledgerSheet()
            }
            .sheet(item: $signInPrompt) { prompt in
                SignInProviderSheet(prompt: prompt)
                    .ledgerSheet()
            }
            .sheet(isPresented: $showMoveServer) {
                SettingsMoveServerSheet()
                    .ledgerSheet()
            }
            .alert(
                L10n.error,
                isPresented: .init(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })
            ) {
                Button(L10n.ok, role: .cancel) {}
            } message: {
                if let errorMessage { Text(errorMessage) }
            }
    }
}

// MARK: - Meal Types View

/// Custom meal types are server-only — the list stays on the direct API. A
/// `List` for the swipe-to-delete; rows in the Ledger look.
struct MealTypesView: View {
    @Environment(BissbilanzAPI.self) private var api
    @Binding var mealTypes: [MealType]

    @State private var newMealTypeName = ""
    @State private var errorMessage: String?

    var body: some View {
        List {
            Section {
                ForEach(mealTypes) { mealType in
                    Text(mealType.name)
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.ink)
                        .frame(maxWidth: .infinity, minHeight: SettingsMetric.rowHeight, alignment: .leading)
                        .ledgerListRow()
                        .swipeActions {
                            Button(role: .destructive) {
                                Task { await deleteMealType(mealType) }
                            } label: {
                                Label(L10n.delete, systemImage: "trash")
                            }
                            .tint(LedgerSwipe.destructive)
                        }
                }
                MealTypeAddRow(name: $newMealTypeName) {
                    Task { await addMealType() }
                }
                .ledgerListRow()
                .listRowSeparator(.hidden)
            } header: {
                SettingsListHeader(L10n.ledgerSettingsMealTypes)
            }
        }
        .ledgerList()
        .environment(\.defaultMinListRowHeight, 1)
        .navigationTitle(L10n.customMealTypes)
        .navigationBarTitleDisplayMode(.inline)
        .keyboardDismissable()
        .alert(
            L10n.error,
            isPresented: .init(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })
        ) {
            Button(L10n.ok, role: .cancel) {}
        } message: {
            if let errorMessage { Text(errorMessage) }
        }
    }

    private func addMealType() async {
        let name = newMealTypeName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return }
        do {
            let mealType = try await api.createMealType(name: name, sortOrder: mealTypes.count + 1)
            mealTypes.append(mealType)
            newMealTypeName = ""
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func deleteMealType(_ mealType: MealType) async {
        do {
            try await api.deleteMealType(id: mealType.id)
            mealTypes.removeAll { $0.id == mealType.id }
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

/// The outlined name field and its Add button under the meal types.
private struct MealTypeAddRow: View {
    @Binding var name: String
    let onAdd: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            TextField(L10n.customMealTypes, text: $name)
                .submitLabel(.done)
                .onSubmit(onAdd)
                .ledgerOutlinedField()
                .controlSize(.small)
            Button(L10n.add, action: onAdd)
                .buttonStyle(.ledgerSecondary)
                .controlSize(.small)
                .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
        .padding(.vertical, 12)
    }
}

/// A Ledger section header as the header of a `List` section: flush with the
/// 24 margin, on the ground so rows scroll under it cleanly.
struct SettingsListHeader<Trailing: View>: View {
    let title: String
    let trailing: Trailing

    init(_ title: String, @ViewBuilder trailing: () -> Trailing) {
        self.title = title
        self.trailing = trailing()
    }

    var body: some View {
        LedgerSectionHeader(title) { trailing }
            .padding(.top, 22)
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Ledger.ground)
            .listRowInsets(EdgeInsets())
    }
}

extension SettingsListHeader where Trailing == EmptyView {
    init(_ title: String) {
        self.init(title) { EmptyView() }
    }
}

/// A caption as a row of a `List` section: what the rows above do.
struct SettingsListCaption: View {
    let text: String

    init(_ text: String) {
        self.text = text
    }

    var body: some View {
        LedgerFormNote(text)
            .padding(.top, 10)
            .padding(.bottom, 6)
            .ledgerListRow()
            .listRowSeparator(.hidden)
    }
}

// MARK: - Visible Nutrients View

struct VisibleNutrientsView: View {
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @Binding var preferences: Preferences

    @State private var selectedNutrients: Set<String> = []
    @State private var isDirty = false
    @State private var isSaving = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: SettingsMetric.groupGap) {
                SettingButtonPair(
                    leading: L10n.selectAll,
                    trailing: L10n.deselectAll,
                    onLeading: {
                        selectedNutrients = Set(NutrientCatalog.all.map(\.key))
                        isDirty = true
                    },
                    onTrailing: {
                        selectedNutrients = []
                        isDirty = true
                    }
                )
                ForEach(NutrientCatalog.categories) { category in
                    VisibleNutrientCategory(
                        title: category.title,
                        nutrients: category.nutrients,
                        selection: $selectedNutrients,
                        isDirty: $isDirty
                    )
                }
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, 8)
            .padding(.bottom, 32)
        }
        .ledgerScreenBackground()
        .navigationTitle(L10n.visibleNutrients)
        .navigationBarTitleDisplayMode(.inline)
        .ledgerToolbarActions {
            if isDirty {
                Button(L10n.save) {
                    Task { await saveNutrients() }
                }
                .buttonStyle(.ledgerTertiary)
                .disabled(isSaving)
            }
        }
        .onAppear {
            selectedNutrients = Set(preferences.visibleNutrients)
        }
    }

    private func saveNutrients() async {
        isSaving = true
        var update = PreferencesUpdate()
        update.visibleNutrients = Array(selectedNutrients)
        preferences = await (try? preferencesRepository.update(update))
            ?? (preferencesRepository.preferences() ?? .defaults)
        isDirty = false
        isSaving = false
    }
}

/// One nutrient category: its header and a switch per nutrient.
private struct VisibleNutrientCategory: View {
    let title: String
    let nutrients: [AdditionalNutrientSpec]
    @Binding var selection: Set<String>
    @Binding var isDirty: Bool

    var body: some View {
        LedgerFormSection(title, endsOnRow: true) {
            ForEach(nutrients) { spec in
                LedgerToggleRow(spec.label, isOn: Binding(
                    get: { selection.contains(spec.key) },
                    set: { checked in
                        if checked {
                            selection.insert(spec.key)
                        } else {
                            selection.remove(spec.key)
                        }
                        isDirty = true
                    }
                ))
            }
        }
    }
}
