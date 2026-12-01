import PhotosUI
import SwiftUI

/// Mirrors the description limit in the server's AI task validation.
private let maxAiTaskDescriptionLength = 2000

/// Edits an open (`pending`) AI task: description, photos, date, time and meal.
/// Completed/dismissed tasks are read-only and never reach this sheet — the
/// list only offers it while the task is still pending.
struct AiTaskEditSheet: View {
    @Environment(BissbilanzAPI.self) private var api
    @Environment(AiTaskStore.self) private var aiTaskStore
    @Environment(\.dismiss) private var dismiss

    let task: AiTask
    var onSaved: (AiTask) -> Void = { _ in }

    @State private var description: String
    @State private var existingPhotoUrls: [String]
    @State private var newImages: [UIImage] = []
    @State private var taskDate: Date
    @State private var mealType: String?
    // Off means the task keeps no specific time — matches the capture sheet's
    // "off means when I sent it" convention, but here off always clears it.
    @State private var setsTime: Bool
    @State private var eatenTime: Date
    @State private var selectedPhotoItems: [PhotosPickerItem] = []
    @State private var showCamera = false
    @State private var isSaving = false
    @State private var errorMessage: String?

    private let mealTypes = ["Breakfast", "Lunch", "Dinner", "Snacks"]

    init(task: AiTask, onSaved: @escaping (AiTask) -> Void = { _ in }) {
        self.task = task
        self.onSaved = onSaved
        _description = State(initialValue: task.description ?? "")
        _existingPhotoUrls = State(initialValue: task.photoUrls)
        _taskDate = State(initialValue: DateFormatting.date(from: task.date) ?? Date())
        _mealType = State(initialValue: task.mealType)
        let eatenDate = task.eatenAt.flatMap { DateFormatting.isoDateTime(from: $0) }
        _setsTime = State(initialValue: eatenDate != nil)
        _eatenTime = State(initialValue: eatenDate ?? Date())
    }

    /// The task's own meal type first, in case it's a custom name the fixed
    /// picker below wouldn't otherwise offer.
    private var mealTypeOptions: [String] {
        guard let existing = task.mealType, !mealTypes.contains(existing) else { return mealTypes }
        return mealTypes + [existing]
    }

    private var totalPhotoCount: Int {
        existingPhotoUrls.count + newImages.count
    }

    private var trimmedDescription: String {
        description.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// The server requires a task to keep a description or at least one photo.
    private var canSave: Bool {
        !trimmedDescription.isEmpty || totalPhotoCount > 0
    }

    private var dayLabel: String {
        L10n.dayLabel(taskDate)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 26) {
                    LedgerScreenHeader(title: L10n.aiTaskEditTitle) {
                        Button(L10n.cancel) { dismiss() }
                            .buttonStyle(.ledgerQuiet)
                    }
                    .padding(.top, 16)
                    AiTaskEditWhenGroup(
                        taskDate: $taskDate,
                        mealType: $mealType,
                        mealTypeOptions: mealTypeOptions,
                        setsTime: $setsTime,
                        eatenTime: $eatenTime,
                        dayLabel: dayLabel
                    )
                    AiTaskEditDescriptionGroup(description: $description)
                    AiTaskEditPhotosGroup(
                        existingPhotoUrls: $existingPhotoUrls,
                        newImages: $newImages,
                        selectedPhotoItems: $selectedPhotoItems,
                        showCamera: $showCamera,
                        canSave: canSave
                    )
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.bottom, 24)
            }
            .keyboardDismissable()
            .ledgerScreenBackground()
            .safeAreaInset(edge: .bottom) {
                LedgerBottomBar {
                    Button(L10n.save) {
                        Task { await save() }
                    }
                    .buttonStyle(.ledgerPrimaryWide)
                    .controlSize(.large)
                    .disabled(isSaving || !canSave)
                }
            }
            .navigationTitle(L10n.aiTaskEditTitle)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar(.hidden, for: .navigationBar)
            .alert(
                L10n.error,
                isPresented: .init(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })
            ) {
                Button(L10n.ok, role: .cancel) {}
            } message: {
                if let errorMessage { Text(errorMessage) }
            }
            .fullScreenCover(isPresented: $showCamera) {
                CameraPicker(
                    onImage: { image in
                        showCamera = false
                        attachCaptured(image)
                    },
                    onCancel: { showCamera = false }
                )
                .ignoresSafeArea()
            }
            .onChange(of: selectedPhotoItems) { _, items in
                guard !items.isEmpty else { return }
                loadPhotos(items)
            }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(Ledger.ground)
    }

    private func attachCaptured(_ image: UIImage) {
        guard totalPhotoCount < AiTaskLimits.maxPhotos else { return }
        Task {
            let shrunk = await image.downscaledForAttachment()
            if totalPhotoCount < AiTaskLimits.maxPhotos { newImages.append(shrunk) }
        }
    }

    private func loadPhotos(_ items: [PhotosPickerItem]) {
        Task {
            var loaded: [UIImage] = []
            for item in items {
                guard let data = try? await item.loadTransferable(type: Data.self),
                      let image = UIImage(data: data)
                else { continue }
                let shrunk = await image.downscaledForAttachment()
                loaded.append(shrunk)
            }
            let room = AiTaskLimits.maxPhotos - totalPhotoCount
            newImages.append(contentsOf: loaded.prefix(room))
            // The picker keeps its selection, so clearing it is what lets the
            // same photo be picked again after a removal.
            selectedPhotoItems = []
        }
    }

    private func save() async {
        guard canSave else { return }
        isSaving = true
        do {
            let uploadedUrls = try await uploadNewPhotos()
            var update = AiTaskUpdate(
                photoUrls: existingPhotoUrls + uploadedUrls, date: taskDate.isoDateString
            )
            // Always sent, never omitted: an emptied description has to reach
            // the server as an explicit null, matching `EntryEditSheet.notes`.
            let storedDescription: String? = trimmedDescription.isEmpty ? nil : trimmedDescription
            update.description = .some(storedDescription)
            update.mealType = .some(mealType)
            update.eatenAt = eatenAtPatchValue()
            let updated = try await aiTaskStore.update(id: task.id, update)
            onSaved(updated)
            dismiss()
        } catch {
            errorMessage = error.localizedDescription
        }
        isSaving = false
    }

    private func uploadNewPhotos() async throws -> [String] {
        guard !newImages.isEmpty else { return [] }
        let maxDimension = AiTaskLimits.photoMaxDimension
        let quality = AiTaskLimits.photoJPEGQuality
        let encoded = newImages.compactMap { $0.downscaledJPEGData(maxDimension: maxDimension, quality: quality) }
        return try await api.uploadAiTaskPhotos(
            encoded.enumerated().map { (data: $0.element, filename: "task_\($0.offset).jpg") }
        )
    }

    /// `.some(nil)` clears `eatenAt`; `.some(value)` sets it. Plain `nil` (time
    /// stays on but the components can't be combined) leaves it untouched
    /// rather than guessing, mirroring `EntryEditSheet.eatenAtString()`.
    private func eatenAtPatchValue() -> String?? {
        guard setsTime else { return .some(nil) }
        guard let value = DateFormatting.eatenAtString(time: eatenTime, on: taskDate) else { return nil }
        return .some(value)
    }
}

/// Day, meal and (optionally) the time the meal was eaten.
private struct AiTaskEditWhenGroup: View {
    @Binding var taskDate: Date
    @Binding var mealType: String?
    let mealTypeOptions: [String]
    @Binding var setsTime: Bool
    @Binding var eatenTime: Date
    let dayLabel: String

    private var mealChoices: [String?] {
        [nil] + mealTypeOptions.map { Optional($0) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(L10n.ledgerRecipesWhen)
            LedgerDateRow(label: L10n.date, selection: $taskDate, range: DateFormatting.entryDateRange)
                .ledgerDivider()
            LedgerMenuPickerRow(
                label: L10n.meal,
                selection: $mealType,
                options: mealChoices,
                title: { $0.map { L10n.mealName($0) } ?? L10n.aiTaskMealNone }
            )
            .ledgerDivider()
            Toggle(L10n.aiTaskSetTime, isOn: $setsTime)
                .toggleStyle(LedgerToggleStyle())
                .ledgerType(.bodyDense)
                .frame(minHeight: Ledger.Metric.touchTarget)
                .ledgerDivider()
            if setsTime {
                VStack(spacing: 0) {
                    TimePickerRow(L10n.time, selection: $eatenTime, caption: dayLabel)
                }
                .ledgerType(.bodyDense)
                .frame(minHeight: Ledger.Metric.touchTarget)
                .padding(.vertical, 2)
                .ledgerDivider()
                LedgerNote(L10n.aiTaskTimeOnDayHint(dayLabel))
                    .padding(.top, 8)
            }
        }
    }
}

/// What was eaten, in an outlined multi-line field, cut at the server's limit.
private struct AiTaskEditDescriptionGroup: View {
    @Binding var description: String

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            LedgerSectionHeader(L10n.aiMealWhatDidYouEat)
            LedgerFieldChrome {
                TextField(L10n.aiMealDescriptionPlaceholder, text: $description, axis: .vertical)
                    .lineLimit(4 ... 8)
                    .padding(.vertical, 12)
                    .onChange(of: description) { _, newValue in
                        if newValue.count > maxAiTaskDescriptionLength {
                            description = String(newValue.prefix(maxAiTaskDescriptionLength))
                        }
                    }
            }
        }
    }
}

/// The attached photos with their remove badges, the camera and library
/// buttons while there is room, and the note on how many fit.
private struct AiTaskEditPhotosGroup: View {
    @Binding var existingPhotoUrls: [String]
    @Binding var newImages: [UIImage]
    @Binding var selectedPhotoItems: [PhotosPickerItem]
    @Binding var showCamera: Bool
    let canSave: Bool

    private var totalPhotoCount: Int {
        existingPhotoUrls.count + newImages.count
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            LedgerSectionHeader(L10n.aiTaskPhotoSectionTitle)
            if !existingPhotoUrls.isEmpty || !newImages.isEmpty {
                AiTaskEditPhotoStrip(existingPhotoUrls: $existingPhotoUrls, newImages: $newImages)
            }
            if totalPhotoCount < AiTaskLimits.maxPhotos {
                HStack(spacing: 10) {
                    if UIImagePickerController.isSourceTypeAvailable(.camera) {
                        Button {
                            showCamera = true
                        } label: {
                            Label(L10n.takePhoto, systemImage: "camera")
                                .frame(maxHeight: .infinity)
                        }
                        .buttonStyle(.ledgerSecondaryWide)
                    }
                    PhotosPicker(
                        selection: $selectedPhotoItems,
                        maxSelectionCount: AiTaskLimits.maxPhotos - totalPhotoCount,
                        matching: .images
                    ) {
                        Label(L10n.choosePhoto, systemImage: "photo.on.rectangle")
                            .frame(maxHeight: .infinity)
                    }
                    .buttonStyle(.ledgerSecondaryWide)
                }
                .fixedSize(horizontal: false, vertical: true)
            }
            AiTaskPhotoNote(count: totalPhotoCount)
            if !canSave {
                LedgerNote(L10n.aiTaskDescriptionOrPhotoRequired, tint: Ledger.warning)
            }
        }
    }
}

private struct AiTaskEditPhotoStrip: View {
    @Binding var existingPhotoUrls: [String]
    @Binding var newImages: [UIImage]

    @ScaledMetric(relativeTo: .body) private var side: CGFloat = 80

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(Array(existingPhotoUrls.enumerated()), id: \.offset) { index, url in
                    ZStack(alignment: .topTrailing) {
                        FoodImageView(imageUrl: url)
                            .frame(width: side, height: side)
                            .clipShape(RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
                            .accessibilityHidden(true)
                        LedgerPhotoRemoveButton(accessibilityLabel: L10n.removePhoto) {
                            existingPhotoUrls.remove(at: index)
                        }
                    }
                }
                ForEach(Array(newImages.enumerated()), id: \.offset) { index, image in
                    ZStack(alignment: .topTrailing) {
                        Image(uiImage: image)
                            .resizable()
                            .scaledToFill()
                            .frame(width: side, height: side)
                            .clipShape(RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
                            .clipped()
                            .accessibilityHidden(true)
                        LedgerPhotoRemoveButton(accessibilityLabel: L10n.removePhoto) {
                            newImages.remove(at: index)
                        }
                    }
                }
            }
        }
    }
}
