import HealthKit
import SwiftUI

/// Settings subpage for the Apple Health integration: connection status plus
/// per-data-type sync toggles grouped by direction. Permissions are requested
/// lazily — only when a type is enabled.
struct AppleHealthSettingsView: View {
    private let healthKit = HealthKitService.shared

    @Environment(SleepRepository.self) private var sleepRepository
    @Environment(EntryRepository.self) private var entryRepository

    @State private var isConfirmingReimport = false
    @State private var isReimporting = false
    @State private var reimportResult: String?

    // Weight and sleep reuse the pre-existing defaults keys so settings made
    // before this page existed carry over unchanged.
    @State private var weightRead = UserDefaults.standard.bool(forKey: HealthKitService.syncEnabledKey)
    @State private var weightWrite = UserDefaults.standard.bool(forKey: HealthKitService.writeWeightEnabledKey)
    @State private var sleepRead = UserDefaults.standard.bool(forKey: HealthKitService.readSleepEnabledKey)
    @State private var sleepWrite = UserDefaults.standard.bool(forKey: HealthKitService.writeSleepEnabledKey)
    @State private var waterWrite = HealthKitService.isWaterWriteEnabled
    @State private var activityRead = UserDefaults.standard.bool(forKey: HealthKitService.readActivityEnabledKey)
    @State private var activityScope = HealthKitService.activityScope
    @State private var nutrientsEnabled: [String: Bool] = Dictionary(
        uniqueKeysWithValues: HealthNutrient.all.map { ($0.key, $0.isEnabled) }
    )

    private var isConnected: Bool {
        weightRead || weightWrite || sleepRead || sleepWrite || waterWrite || activityRead
            || nutrientsEnabled.values.contains(true)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: SettingsMetric.groupGap) {
                statusSection
                readingSection
                writingSection
                nutrientSection
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, 20)
            .padding(.bottom, 32)
        }
        .ledgerScreenBackground()
        .navigationTitle(L10n.appleHealth)
        .navigationBarTitleDisplayMode(.inline)
        .confirmationDialog(
            L10n.healthReimportSleep,
            isPresented: $isConfirmingReimport,
            titleVisibility: .visible
        ) {
            Button(L10n.healthReimportSleep, role: .destructive) {
                Task { await reimportSleep() }
            }
            Button(L10n.cancel, role: .cancel) {}
        } message: {
            Text(L10n.healthReimportSleepConfirm)
        }
        .alert(
            L10n.appleHealth,
            isPresented: Binding(
                get: { reimportResult != nil },
                set: { if !$0 { reimportResult = nil } }
            )
        ) {
            Button(L10n.ok, role: .cancel) {}
        } message: {
            Text(reimportResult ?? "")
        }
    }

    private func reimportSleep() async {
        isReimporting = true
        let updated = await HealthKitImporter.reimportSleep(into: sleepRepository)
        isReimporting = false
        reimportResult = L10n.healthReimportSleepResult(updated)
    }

    // MARK: - Status

    private var statusSection: some View {
        LedgerFormSection(
            L10n.appleHealth,
            footer: isConnected ? L10n.healthDisconnectFooter : L10n.healthConnectFooter,
            endsOnRow: true
        ) {
            LedgerSectionStatus(
                text: isConnected ? L10n.healthConnected : L10n.healthNotConnected,
                tint: isConnected ? Ledger.positive : Ledger.secondary
            )
        } content: {
            if isConnected {
                SettingActionRow(L10n.healthDisconnect, role: .destructive) {
                    disconnect()
                }
            } else {
                SettingActionRow(L10n.healthConnect, systemImage: "chevron.right") {
                    connect()
                }
            }
        }
    }

    // MARK: - Reading from Health

    private var readingSection: some View {
        LedgerFormSection(L10n.healthReadingSection, footer: L10n.healthReadingFooter, endsOnRow: true) {
            HealthSyncRow(
                name: L10n.weight,
                identifier: HKQuantityTypeIdentifier.bodyMass.rawValue,
                lastSyncKind: HealthKitService.weightReadSyncKind,
                isOn: toggleBinding($weightRead, key: HealthKitService.syncEnabledKey) {
                    await healthKit.requestReadAuthorization()
                }
            )
            HealthSyncRow(
                name: L10n.sleep,
                identifier: HKCategoryTypeIdentifier.sleepAnalysis.rawValue,
                lastSyncKind: HealthKitService.sleepReadSyncKind,
                isOn: toggleBinding($sleepRead, key: HealthKitService.readSleepEnabledKey) {
                    await healthKit.requestSleepReadAuthorization()
                }
            )
            if sleepRead {
                SettingActionRow(L10n.healthReimportSleep, systemImage: "arrow.clockwise", isBusy: isReimporting) {
                    isConfirmingReimport = true
                }
            }
            HealthSyncRow(
                name: L10n.healthActivityCalories,
                identifier: HKQuantityTypeIdentifier.activeEnergyBurned.rawValue,
                lastSyncKind: HealthKitService.activityReadSyncKind,
                isOn: toggleBinding($activityRead, key: HealthKitService.readActivityEnabledKey) {
                    await importActivity()
                }
            )
            if activityRead {
                LedgerChoiceRow(
                    L10n.healthActivityScope,
                    selection: activityScopeBinding,
                    options: HealthActivityScope.allCases,
                    title: Self.label(for:)
                )
                LedgerFormNote(L10n.healthActivityScopeDesc)
                    .padding(.top, 10)
            }
        }
    }

    private nonisolated static func label(for scope: HealthActivityScope) -> String {
        switch scope {
        case .workouts: L10n.healthActivityScopeWorkouts
        case .allActivity: L10n.healthActivityScopeAll
        }
    }

    // MARK: - Writing to Health

    private var writingSection: some View {
        LedgerFormSection(L10n.healthWritingSection, footer: L10n.healthWritingFooter, endsOnRow: true) {
            HealthSyncRow(
                name: L10n.weight,
                identifier: HKQuantityTypeIdentifier.bodyMass.rawValue,
                lastSyncKind: HealthKitService.weightWriteSyncKind,
                isOn: toggleBinding($weightWrite, key: HealthKitService.writeWeightEnabledKey) {
                    await healthKit.requestWriteAuthorization()
                }
            )
            HealthSyncRow(
                name: L10n.sleep,
                identifier: HKCategoryTypeIdentifier.sleepAnalysis.rawValue,
                lastSyncKind: HealthKitService.sleepWriteSyncKind,
                isOn: toggleBinding($sleepWrite, key: HealthKitService.writeSleepEnabledKey) {
                    await healthKit.requestSleepWriteAuthorization()
                }
            )
            HealthSyncRow(
                name: L10n.healthWaterCounter,
                identifier: HKQuantityTypeIdentifier.dietaryWater.rawValue,
                lastSyncKind: HealthKitService.waterWriteSyncKind,
                isOn: toggleBinding($waterWrite, key: HealthKitService.writeWaterEnabledKey) {
                    await writeWater()
                }
            )
        }
    }

    // MARK: - Nutrients

    private var nutrientSection: some View {
        LedgerFormSection(L10n.healthNutrientsSection, endsOnRow: true) {
            LedgerFormNote(L10n.healthNutrientsFooter)
                .padding(.top, 10)
            SettingButtonPair(
                leading: L10n.selectAll,
                trailing: L10n.deselectAll,
                onLeading: { setAllNutrients(true) },
                onTrailing: { setAllNutrients(false) }
            )
            ForEach(HealthNutrient.categories, id: \.name) { category in
                SettingSubheader(category.name)
                ForEach(category.nutrients) { nutrient in
                    HealthSyncRow(
                        name: nutrient.name,
                        identifier: nutrient.identifier.rawValue,
                        lastSyncKind: HealthKitService.nutrientWriteSyncKind(nutrient.key),
                        isOn: nutrientBinding(nutrient)
                    )
                }
            }
        }
    }

    // MARK: - Bindings

    /// Persists the toggle and lazily requests the type's permission when it
    /// is switched on.
    private func toggleBinding(
        _ source: Binding<Bool>,
        key: String,
        onEnable: @escaping () async -> Bool
    ) -> Binding<Bool> {
        Binding(
            get: { source.wrappedValue },
            set: { enabled in
                source.wrappedValue = enabled
                UserDefaults.standard.set(enabled, forKey: key)
                Task {
                    if enabled {
                        _ = await onEnable()
                    }
                    HealthBackgroundDelivery.update()
                }
            }
        )
    }

    private var activityScopeBinding: Binding<HealthActivityScope> {
        Binding(
            get: { activityScope },
            set: { scope in
                activityScope = scope
                HealthKitService.activityScope = scope
                Task {
                    _ = await importActivity()
                    HealthBackgroundDelivery.update()
                }
            }
        )
    }

    private func nutrientBinding(_ nutrient: HealthNutrient) -> Binding<Bool> {
        Binding(
            get: { nutrientsEnabled[nutrient.key] ?? false },
            set: { enabled in
                nutrientsEnabled[nutrient.key] = enabled
                UserDefaults.standard.set(enabled, forKey: nutrient.defaultsKey)
                if enabled {
                    Task { _ = await healthKit.requestNutritionWriteAuthorization([nutrient]) }
                }
            }
        )
    }

    // MARK: - Actions

    /// Imports at once, so a switch or a changed scope shows on Today without
    /// waiting for the next time the app comes to the front.
    private func importActivity() async -> Bool {
        guard await healthKit.requestActivityReadAuthorization() else { return false }
        if await HealthKitImporter.importActivityIfEnabled(into: entryRepository) {
            NotificationCenter.default.post(name: HealthKitImporter.didImportNotification, object: nil)
        }
        return true
    }

    private func writeWater() async -> Bool {
        guard await healthKit.requestWaterWriteAuthorization() else { return false }
        entryRepository.syncDayToHealth(DateFormatting.isoString(from: Date()))
        return true
    }

    /// Mirrors the old master toggle: connecting turns on the weight import
    /// and asks for read permission. Everything else stays opt-in below.
    private func connect() {
        weightRead = true
        UserDefaults.standard.set(true, forKey: HealthKitService.syncEnabledKey)
        Task {
            _ = await healthKit.requestReadAuthorization()
            HealthBackgroundDelivery.update()
        }
    }

    /// HealthKit has no API to revoke permissions — disconnecting turns every
    /// sync toggle off; revocation lives in the Health app (see footer).
    private func disconnect() {
        weightRead = false
        weightWrite = false
        sleepRead = false
        sleepWrite = false
        waterWrite = false
        activityRead = false
        let defaults = UserDefaults.standard
        defaults.set(false, forKey: HealthKitService.syncEnabledKey)
        defaults.set(false, forKey: HealthKitService.writeWeightEnabledKey)
        defaults.set(false, forKey: HealthKitService.readSleepEnabledKey)
        defaults.set(false, forKey: HealthKitService.writeSleepEnabledKey)
        defaults.set(false, forKey: HealthKitService.writeWaterEnabledKey)
        defaults.set(false, forKey: HealthKitService.readActivityEnabledKey)
        setAllNutrients(false)
        HealthBackgroundDelivery.update()
    }

    /// All nutrient toggles at once — enabling requests one combined
    /// permission sheet instead of forty individual ones.
    private func setAllNutrients(_ enabled: Bool) {
        let defaults = UserDefaults.standard
        for nutrient in HealthNutrient.all {
            nutrientsEnabled[nutrient.key] = enabled
            defaults.set(enabled, forKey: nutrient.defaultsKey)
        }
        if enabled {
            Task { _ = await healthKit.requestNutritionWriteAuthorization(HealthNutrient.all) }
        }
    }
}

/// One data type: name, the raw HealthKit identifier in mono, when it last
/// synced, and its switch.
private struct HealthSyncRow: View {
    let name: String
    let identifier: String
    let lastSyncKind: String
    @Binding var isOn: Bool

    var body: some View {
        LedgerRowFrame {
            Toggle(isOn: $isOn) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(name)
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.ink)
                    Text(identifier)
                        .ledgerType(.meta)
                        .foregroundStyle(Ledger.secondary)
                        .lineLimit(1)
                        .truncationMode(.middle)
                    if let lastSync = HealthKitService.lastSync(lastSyncKind) {
                        Text(L10n.healthLastSynced(lastSync.formatted(.relative(presentation: .named))))
                            .ledgerType(.label)
                            .foregroundStyle(Ledger.secondary)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }
}
