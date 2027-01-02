import SwiftUI

/// Every exercise to look up: the catalogue and the user's own ones.
struct TrainingExercisesView: View {
    @Environment(TrainingRepository.self) private var trainingRepository
    @State private var opened: String?
    @State private var showsNew = false
    /// Made just now; opened once its sheet is gone.
    @State private var created: String?

    var body: some View {
        Group {
            if let library = trainingRepository.library {
                ExercisePicker(library: library, showsRemoved: true) { opened = $0.id }
                    .padding(.top, 8)
            } else {
                ProgressView()
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .ledgerScreenBackground()
        .navigationTitle(L10n.trainingExercises)
        .navigationBarTitleDisplayMode(.inline)
        .ledgerToolbarActions {
            LedgerIconButton(systemImage: "plus", accessibilityLabel: L10n.trainingNewExercise, tint: Ledger.accent) {
                showsNew = true
            }
        }
        .navigationDestination(item: $opened) { TrainingExerciseView(exerciseId: $0) }
        .sheet(isPresented: $showsNew, onDismiss: openCreated) {
            if let library = trainingRepository.library {
                OwnExerciseSheet(library: library, exercise: nil) { created = $0.id }
                    .ledgerSheet()
            }
        }
        .loadsTraining()
    }

    private func openCreated() {
        opened = created ?? opened
        created = nil
    }
}

/// One exercise: how it is done, its muscles, the last workouts with it, and an own one's edits.
struct TrainingExerciseView: View {
    let exerciseId: String

    @Environment(TrainingRepository.self) private var trainingRepository
    @State private var isEditing = false
    @State private var openedSession: String?

    private var own: TrainingExercise? {
        trainingRepository.exercises?.first { $0.id == exerciseId }
    }

    var body: some View {
        ScrollView {
            if let library = trainingRepository.library {
                page(library)
            }
        }
        .ledgerScreenBackground()
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .ledgerToolbarActions {
            if own != nil {
                Button(L10n.trainingEdit) { isEditing = true }
                    .buttonStyle(.ledgerTertiary)
            }
        }
        .navigationDestination(item: $openedSession) { TrainingSessionView(sessionId: $0) }
        .sheet(isPresented: $isEditing) {
            if let library = trainingRepository.library, let own {
                OwnExerciseSheet(library: library, exercise: own) { _ in }
                    .ledgerSheet()
            }
        }
        .loadsTraining()
    }

    private func page(_ library: TrainingLibrary) -> some View {
        VStack(alignment: .leading, spacing: Ledger.Metric.blockGap) {
            VStack(alignment: .leading, spacing: 2) {
                if own != nil {
                    Text(L10n.trainingOwn)
                        .ledgerType(.eyebrow)
                        .foregroundStyle(Ledger.secondary)
                }
                LedgerTitle(library.name(of: exerciseId, fallback: ""), type: .titleLarge)
            }
            ExerciseDetails(exerciseId: exerciseId, library: library, onOpenSession: { openedSession = $0 })
            if let own {
                SettingActionRow(
                    own.archived ? L10n.trainingRestore : L10n.trainingArchive,
                    supportingText: own.archived ? nil : L10n.trainingArchiveHint,
                    role: own.archived ? nil : .destructive,
                    divider: false
                ) { toggleArchived(own) }
            }
        }
        .padding(.bottom, Ledger.Metric.screenPadding)
        .ledgerScreenPadding()
    }

    private func toggleArchived(_ exercise: TrainingExercise) {
        var changed = exercise
        changed.archived.toggle()
        trainingRepository.save(changed)
    }
}
