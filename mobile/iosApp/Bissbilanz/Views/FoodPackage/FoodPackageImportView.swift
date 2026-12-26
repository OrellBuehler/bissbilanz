import SwiftUI
import UniformTypeIdentifiers

extension UTType {
    /// A Bissbilanz food package: a zip that opens in this app. Declared as an
    /// exported type in `project.yml`, so files named `*.bissbilanz` offer to open here.
    static let foodPackage = UTType(exportedAs: "com.bissbilanz.food-package", conformingTo: .zip)
}

/// Review and import a food package someone shared — the iOS counterpart of the
/// web's FoodPackageImportDialog. In synced mode the file is sent twice (preview,
/// then import with the chosen resolutions), so its bytes are kept here; in local
/// mode the same two steps run against the on-device store.
struct FoodPackageImportView: View {
    /// A package another app handed over (already copied into the temporary
    /// directory); it is analyzed as soon as the view appears.
    var fileURL: URL?
    /// Why a handed-over file could not even be staged.
    var initialError: String?

    @Environment(BissbilanzAPI.self) private var api
    @Environment(AppModeManager.self) private var appMode
    @Environment(FoodRepository.self) private var foodRepository
    @Environment(RecipeRepository.self) private var recipeRepository
    @Environment(SyncManager.self) private var syncManager
    @Environment(AuthManager.self) private var authManager
    @Environment(BulkUploadManager.self) private var bulkUploads
    @Environment(\.modelContext) private var modelContext

    @State private var showPicker = false
    @State private var fileData: Data?
    @State private var fileName = "package.bissbilanz"
    @State private var preview: FoodPackagePreview?
    @State private var foodActions: [String: FoodPackageAction] = [:]
    @State private var recipeActions: [String: FoodPackageAction] = [:]
    @State private var foodMappings: [String: Food] = [:]
    @State private var pickingItem: FoodPackageNewFoodItem?
    @State private var result: FoodPackageImportResult?
    @State private var analyzing = false
    @State private var importing = false
    @State private var errorMessage: String?
    @State private var bulkURL: URL?
    @State private var bulkInfo: BulkPackageInfo?
    @State private var bulkScoped = false
    @State private var bulkRun = BulkImportRun()
    @State private var showCloudConfirmation = false

    private static let maxBytes = FoodPackageFormat.maxPackageBytes

    private var backend: any FoodPackageBackend {
        FoodPackageBackends.make(
            appMode: appMode, api: api, foodRepository: foodRepository,
            recipeRepository: recipeRepository, syncManager: syncManager, context: modelContext
        )
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 26) {
                content
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, 12)
            .padding(.bottom, 24)
        }
        .ledgerScreenBackground()
        .navigationTitle(L10n.foodPackageImportTitle)
        .navigationBarTitleDisplayMode(.inline)
        .safeAreaInset(edge: .bottom) {
            if preview != nil, result == nil {
                LedgerBottomBar {
                    Button {
                        Task { await commit() }
                    } label: {
                        if importing {
                            ProgressView()
                        } else {
                            Text(L10n.foodPackageImportButton)
                        }
                    }
                    .buttonStyle(.ledgerPrimaryWide)
                    .controlSize(.large)
                    .disabled(importing || analyzing)
                }
            }
        }
        .confirmationDialog(
            L10n.bulkImportCloudTitle, isPresented: $showCloudConfirmation, titleVisibility: .visible
        ) {
            Button(L10n.bulkImportCloudContinue) { startBulkImport() }
            Button(L10n.cancel, role: .cancel) {}
        } message: {
            Text(L10n.bulkImportCloudMessage)
        }
        // Leaving the screen ends an import in progress — it is the only place its progress shows;
        // what was added stays, and importing the file again carries on.
        .onDisappear {
            if bulkRun.isRunning {
                bulkRun.cancel()
            } else {
                releaseBulkFile()
            }
        }
        .fileImporter(isPresented: $showPicker, allowedContentTypes: [.foodPackage, .zip, .json, .data]) { picked in
            Task { await load(picked) }
        }
        .sheet(item: $pickingItem) { item in
            NavigationStack {
                FoodPicker(
                    onPicked: { food in foodMappings[item.ref] = food },
                    dimension: ServingUnit(rawValue: item.servingUnit)?.dimension,
                    allowsOpenFoodFacts: false
                )
                .ledgerToolbarItems {
                    Button(L10n.close) { pickingItem = nil }
                        .buttonStyle(.ledgerQuiet)
                } trailing: {
                    EmptyView()
                }
            }
            .ledgerSheet()
        }
        .task {
            if let initialError {
                errorMessage = initialError
            } else if let fileURL, fileData == nil {
                await load(.success(fileURL))
            }
        }
    }

    /// The result once imported, the bulk flow for a package too big to
    /// review, the review of a previewed package, or the start: what an
    /// import does and the file button.
    @ViewBuilder
    private var content: some View {
        if let result {
            FoodPackageResultGroup(result: result)
        } else if let bulkInfo {
            FoodPackageBulkGroup(
                info: bulkInfo,
                run: bulkRun,
                isLocal: appMode.isLocal,
                errorMessage: errorMessage,
                onStart: {
                    if appMode.isLocal {
                        showCloudConfirmation = true
                    } else {
                        startBulkImport()
                    }
                },
                onStop: { bulkRun.cancel() },
                onChooseFile: { showPicker = true }
            )
        } else if analyzing {
            HStack(spacing: 12) {
                ProgressView()
                Text(L10n.foodPackageAnalyzing)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.secondary)
            }
            .padding(.top, 8)
        } else if let preview {
            FoodPackageReviewSummary(preview: preview, errorMessage: errorMessage) {
                showPicker = true
            }
            if !preview.newFoods.items.isEmpty {
                FoodPackageNewFoodsGroup(items: preview.newFoods.items, mappings: $foodMappings) {
                    pickingItem = $0
                }
            }
            if !preview.conflicts.foods.isEmpty {
                FoodPackageFoodConflictsGroup(conflicts: preview.conflicts.foods, actions: $foodActions)
            }
            if !preview.conflicts.recipes.isEmpty {
                FoodPackageRecipeConflictsGroup(conflicts: preview.conflicts.recipes, actions: $recipeActions)
            }
        } else {
            FoodPackageImportStart(errorMessage: errorMessage) {
                showPicker = true
            }
        }
    }

    // MARK: - Bulk import

    private func startBulkImport() {
        guard let bulkURL, let bulkInfo else { return }
        errorMessage = nil
        let destination: BulkImportDestination
        if appMode.isLocal {
            destination = .local
        } else if let userId = authManager.userId {
            destination = .synced(userId: userId)
        } else {
            errorMessage = L10n.bulkImportNeedsSignIn
            return
        }
        let repository = foodRepository
        let uploads = bulkUploads
        let context = modelContext
        let scoped = bulkScoped
        bulkRun.start(
            container: context.container,
            fileURL: bulkURL,
            info: bulkInfo,
            destination: destination,
            prepare: {
                // The duplicate check only sees foods this device holds: pull the account's first.
                guard case .synced = destination else { return }
                do {
                    try await repository.mirrorAll()
                } catch {
                    ErrorReporter.captureWarning(
                        "Mirroring foods before a bulk import failed",
                        context: ["reason": ErrorReporter.reason(for: error)]
                    )
                }
            },
            finish: { summary in
                if case .synced = destination { await uploads.noteImported(count: summary.created) }
                WidgetSnapshotWriter.scheduleUpdate(context: context)
            },
            stopped: {
                if case .synced = destination {
                    await uploads.refreshCounts()
                    uploads.start()
                }
            },
            cleanup: {
                if scoped { bulkURL.stopAccessingSecurityScopedResource() }
            }
        )
        bulkScoped = false
    }

    private func releaseBulkFile() {
        if bulkScoped, let bulkURL { bulkURL.stopAccessingSecurityScopedResource() }
        bulkScoped = false
    }

    // MARK: - Actions

    private func load(_ picked: Result<URL, Error>) async {
        errorMessage = nil
        releaseBulkFile()
        bulkInfo = nil
        bulkURL = nil
        bulkRun = BulkImportRun()
        do {
            let url = try picked.get()
            let scoped = url.startAccessingSecurityScopedResource()
            var keepAccess = false
            defer { if scoped, !keepAccess { url.stopAccessingSecurityScopedResource() } }
            analyzing = true
            defer { analyzing = false }
            let route = try await Task.detached(priority: .userInitiated) {
                try BulkPackageProbe.assess(fileURL: url)
            }.value
            if case let .bulk(info) = route {
                // Too big to preview: it is imported from the file itself, which has to stay
                // reachable until the import ends.
                fileData = nil
                preview = nil
                bulkURL = url
                bulkInfo = info
                bulkScoped = scoped
                keepAccess = true
                return
            }
            let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
            guard size <= Self.maxBytes else {
                errorMessage = L10n.foodPackageFileTooLarge
                return
            }
            fileData = try Data(contentsOf: url)
            fileName = url.lastPathComponent
            await analyze()
        } catch let error as FoodPackageError {
            errorMessage = FoodPackageErrorText.message(for: error)
        } catch {
            ErrorReporter.capture(error)
            errorMessage = L10n.foodPackageOpenFailed
        }
    }

    private func analyze() async {
        guard let fileData else { return }
        analyzing = true
        defer { analyzing = false }
        do {
            // A file that is no package at all gets the same friendly answer in both
            // modes, and never travels to the server. Anything subtler is left to
            // whoever applies the package (the server words those itself).
            if !appMode.isLocal {
                let problem = await Task.detached(priority: .userInitiated) {
                    FoodPackageErrorText.obviousProblem(in: fileData)
                }.value
                if let problem { throw problem }
            }
            let loaded = try await backend.preview(fileData, filename: fileName)
            preview = loaded
            foodMappings = [:]
            foodActions = FoodPackageResolutionModel.initial(loaded.conflicts.foods.map(\.resolvable))
            recipeActions = FoodPackageResolutionModel.initial(loaded.conflicts.recipes.map(\.resolvable))
        } catch {
            preview = nil
            errorMessage = FoodPackageErrorText.message(for: error, fallback: nil)
        }
    }

    private func commit() async {
        guard let fileData, let preview else { return }
        importing = true
        defer { importing = false }
        errorMessage = nil
        do {
            result = try await backend.importPackage(
                fileData,
                filename: fileName,
                resolutions: FoodPackageResolutionModel.resolutions(
                    for: preview, foods: foodActions, recipes: recipeActions,
                    mappings: foodMappings.mapValues(\.id)
                )
            )
        } catch where FoodPackageErrorText.isStale(error) {
            // The data changed since the preview: review again.
            await analyze()
            if self.preview != nil { errorMessage = L10n.foodPackageStale }
        } catch {
            // Already captured by the API client; keep the reason next to the message.
            ErrorReporter.addBreadcrumb(
                "food package import failed: \(error.localizedDescription)",
                category: "food-package"
            )
            errorMessage = FoodPackageErrorText.message(for: error, fallback: L10n.foodPackageImportFailed)
        }
    }
}

/// What the user is told when a package cannot be read or applied — whichever
/// backend said no.
enum FoodPackageErrorText {
    static func isStale(_ error: Error) -> Bool {
        if case APIError.conflict = error { return true }
        if let error = error as? FoodPackageError {
            return error == .stalePreview || error == .packageChanged
        }
        return false
    }

    /// Why a file is no package at all (wrong kind of file, damaged, a newer format) —
    /// nil when it reads as one, or fails a rule only whoever applies it should judge.
    static func obviousProblem(in data: Data) -> FoodPackageError? {
        guard case let .failure(error) = Result(catching: { try FoodPackageReader.read(data) }),
              let problem = error as? FoodPackageError else { return nil }
        if case .invalid = problem { return nil }
        return problem
    }

    /// `fallback` replaces the raw description of an error nothing else explains.
    static func message(for error: Error, fallback: String?) -> String {
        if let error = error as? FoodPackageError {
            return message(for: error)
        }
        if case let APIError.badRequest(body) = error {
            return serverMessage(body).map(friendly) ?? fallback ?? L10n.foodPackageImportFailed
        }
        return fallback ?? error.localizedDescription
    }

    static func message(for error: FoodPackageError) -> String {
        switch error {
        case .empty: L10n.foodPackageEmptyFile
        case .tooLarge: L10n.foodPackageFileTooLarge
        case .tooManyFiles: L10n.foodPackageTooManyFiles
        case .damaged: L10n.foodPackageDamaged
        case .notAPackage, .missingManifest: L10n.foodPackageNotAPackage
        case .accountExport: L10n.foodPackageAccountExport
        case .newerVersion: L10n.foodPackageNewerVersion
        case let .invalid(detail): L10n.foodPackageInvalid(detail)
        case .stalePreview, .packageChanged: L10n.foodPackageStale
        case let .badRequest(message): message
        case .nothingToExport: L10n.foodPackageNothingSelected
        case .notUploaded: L10n.foodPackageNotUploaded
        case .exportTooLarge: L10n.foodPackageTooLarge
        case .tooManyFoods, .tooManyRecipes: L10n.foodPackageTooManyItems
        }
    }

    /// The server words its rejections in English; the ones a user can hit by picking
    /// the wrong file get the localized text instead.
    private static func friendly(_ message: String) -> String {
        if message.hasPrefix("Unrecognized file") || message.contains("does not contain a readable") {
            return L10n.foodPackageNotAPackage
        }
        if message.contains("full account export") { return L10n.foodPackageAccountExport }
        if message.contains("newer version of Bissbilanz") { return L10n.foodPackageNewerVersion }
        if message.contains("damaged") { return L10n.foodPackageDamaged }
        return message
    }

    /// The server's `{ "error": … }` text for a rejected file (e.g. an account export).
    private static func serverMessage(_ body: String?) -> String? {
        guard let data = body?.data(using: .utf8),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let message = json["error"] as? String,
              message != "Validation failed" else { return nil }
        return message
    }
}

/// Incoming thumbnails arrive as small inline `data:` URLs; existing images load
/// through `FoodImageView` (authenticated server uploads, public URLs and, in
/// local mode, photos stored on the device).
struct FoodPackageThumbnail: View {
    let imageUrl: String?

    @ScaledMetric(relativeTo: .body) private var side: CGFloat = 40

    var body: some View {
        if let imageUrl {
            Group {
                if imageUrl.hasPrefix("data:"),
                   let comma = imageUrl.firstIndex(of: ","),
                   let data = Data(base64Encoded: String(imageUrl[imageUrl.index(after: comma)...])),
                   let image = UIImage(data: data)
                {
                    Image(uiImage: image).resizable().scaledToFill()
                } else {
                    FoodImageView(imageUrl: imageUrl)
                }
            }
            .frame(width: side, height: side)
            .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
            .accessibilityHidden(true)
        }
    }
}
