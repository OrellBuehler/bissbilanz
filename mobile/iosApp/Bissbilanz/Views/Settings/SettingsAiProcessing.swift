import SwiftUI

/// Who processes queued AI tasks (the MCP assistant or this iPhone), auto-log
/// vs review-first, a capability readout, and — folded in here since it's the
/// same "AI on this device" territory — whether a meal estimate (here or in
/// AIMealSheet) may fall back to Apple's Private Cloud Compute when on-device
/// estimation isn't available or good enough (MealEstimatorPrivateCloud.swift).
/// The processor picker itself is server-only (hidden in Local mode, which has
/// no task queue to route); the PCC toggle stays device-local and visible
/// regardless of AppMode, like before. Hidden entirely when neither half has
/// anything to show.
struct SettingsAiProcessingSection: View {
    @Environment(AppModeManager.self) private var appModeManager
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @Binding var preferences: Preferences

    private var claudeOption: ClaudeProcessorOption {
        ClaudeProcessorOption.resolve(
            effective: preferences.effectiveAiTaskProcessor,
            capability: preferencesRepository.claudeCapability
        )
    }

    private var isClaudeChosen: Bool {
        preferences.effectiveAiTaskProcessor == Preferences.aiTaskProcessorClaude
    }

    private var isDeviceProcessor: Bool {
        preferences.effectiveAiTaskProcessor == Preferences.aiTaskProcessorDevice
    }

    private var footerLines: [String] {
        var lines: [String] = []
        if !appModeManager.isLocal, isDeviceProcessor {
            lines.append(L10n.aiTaskProcessorAutoLogFooter)
        }
        if !appModeManager.isLocal, claudeOption == .selectable, isClaudeChosen {
            lines.append(L10n.aiTaskAutoLogFooterClaude)
        }
        if PrivateCloudComputeSettings.isSupported {
            lines.append(L10n.aiPrivateCloudToggleFooter)
        }
        return lines
    }

    var body: some View {
        if !appModeManager.isLocal || PrivateCloudComputeSettings.isSupported {
            SettingsSection(L10n.aiTaskProcessorSectionTitle) {
                if !appModeManager.isLocal {
                    SettingsAiProcessorRows(preferences: $preferences)
                }

                if PrivateCloudComputeSettings.isSupported {
                    SettingMirroredToggleRow(
                        L10n.aiPrivateCloudToggleLabel,
                        read: { PrivateCloudComputeSettings.isEnabled },
                        write: { PrivateCloudComputeSettings.isEnabled = $0 }
                    )
                }

                if !footerLines.isEmpty {
                    VStack(alignment: .leading, spacing: 6) {
                        ForEach(footerLines, id: \.self) { line in
                            SettingCaption(line)
                        }
                    }
                    .padding(.top, 10)
                }
            }
        }
    }
}

private struct SettingsAiProcessorRows: View {
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @Binding var preferences: Preferences

    private var claudeOption: ClaudeProcessorOption {
        ClaudeProcessorOption.resolve(
            effective: preferences.effectiveAiTaskProcessor,
            capability: preferencesRepository.claudeCapability
        )
    }

    private var isClaudeChosen: Bool {
        preferences.effectiveAiTaskProcessor == Preferences.aiTaskProcessorClaude
    }

    private var isDeviceProcessor: Bool {
        preferences.effectiveAiTaskProcessor == Preferences.aiTaskProcessorDevice
    }

    private var showsAutoLogToggle: Bool {
        isDeviceProcessor || isClaudeChosen
    }

    private var processorLabel: String {
        switch preferences.effectiveAiTaskProcessor {
        case Preferences.aiTaskProcessorDevice: L10n.aiTaskProcessorOptionDevice
        case Preferences.aiTaskProcessorClaude:
            claudeOption == .unavailable ? L10n.aiTaskProcessorOptionClaudeUnavailable : L10n.aiTaskProcessorOptionClaude
        default: L10n.aiTaskProcessorOptionAssistant
        }
    }

    /// Claude is offered only while the server says it is available. When it
    /// is the stored choice but not available, the option stays (so the menu
    /// still shows the real choice) but cannot be selected again.
    @ViewBuilder
    private var claudePickerOption: some View {
        switch claudeOption {
        case .hidden:
            EmptyView()
        case .selectable:
            Text(L10n.aiTaskProcessorOptionClaude).tag(Preferences.aiTaskProcessorClaude)
        case .unavailable:
            Text(L10n.aiTaskProcessorOptionClaudeUnavailable)
                .tag(Preferences.aiTaskProcessorClaude)
                .disabled(true)
        }
    }

    var body: some View {
        SettingChoiceRow(L10n.aiTaskProcessorPickerLabel, selection: Binding(
            get: { preferences.effectiveAiTaskProcessor },
            set: { newValue in
                Task {
                    var update = PreferencesUpdate()
                    update.aiTaskProcessor = newValue
                    preferences = await (try? preferencesRepository.update(update))
                        ?? (preferencesRepository.preferences() ?? .defaults)
                }
            }
        ), valueLabel: processorLabel) {
            Text(L10n.aiTaskProcessorOptionAssistant).tag(Preferences.aiTaskProcessorAssistant)
            Text(L10n.aiTaskProcessorOptionDevice).tag(Preferences.aiTaskProcessorDevice)
            claudePickerOption
        }

        SettingsClaudeProcessorDetails(option: claudeOption, isChosen: isClaudeChosen)

        if showsAutoLogToggle {
            SettingToggleRow(L10n.aiTaskProcessorAutoLogToggle, isOn: Binding(
                get: { preferences.aiTaskAutoLog },
                set: { newValue in
                    Task {
                        var update = PreferencesUpdate()
                        update.aiTaskAutoLog = newValue
                        preferences = await (try? preferencesRepository.update(update))
                            ?? (preferencesRepository.preferences() ?? .defaults)
                    }
                }
            ))
        }

        if isDeviceProcessor {
            SettingsAiDeviceRows()
        }
    }
}

private struct SettingsClaudeProcessorDetails: View {
    @Environment(PreferencesRepository.self) private var preferencesRepository
    let option: ClaudeProcessorOption
    let isChosen: Bool

    var body: some View {
        switch option {
        case .hidden:
            EmptyView()
        case .unavailable:
            VStack(alignment: .leading, spacing: 10) {
                LedgerNotice(
                    L10n.aiTaskProcessorClaudeUnavailableHint,
                    systemImage: "exclamationmark.triangle",
                    tone: .warning
                )
                SettingCaption(L10n.aiTaskProcessorClaudePrivacy)
            }
            .padding(.vertical, 12)
            .ledgerDivider()
        case .selectable:
            VStack(alignment: .leading, spacing: 6) {
                SettingCaption(L10n.aiTaskProcessorClaudePrivacy)
                if isChosen, let remaining = preferencesRepository.claudeCapability?.remainingBudgetUsd {
                    Text(L10n.aiTaskProcessorClaudeRemaining(remaining))
                        .ledgerType(.metaLarge)
                        .foregroundStyle(Ledger.secondary)
                }
            }
            .padding(.vertical, 12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .ledgerDivider()
        }
    }
}

private struct SettingsAiDeviceRows: View {
    @Environment(MealEstimator.self) private var mealEstimator

    private var onDeviceCapabilityText: String {
        switch mealEstimator.availability {
        case .available: L10n.aiTaskProcessorOnDeviceAvailable
        case .deviceNotEligible: L10n.aiMealDeviceNotEligible
        case .appleIntelligenceDisabled: L10n.aiMealAppleIntelligenceDisabled
        case .modelNotReady: L10n.aiMealModelNotReady
        case .osUnsupported: L10n.aiMealOsUnsupported
        }
    }

    var body: some View {
        // Still allowed when this device can't currently estimate at all — it
        // may simply be waiting on the model to finish downloading, or on
        // Apple Intelligence being turned on.
        if !mealEstimator.canEstimate {
            LedgerNotice(L10n.aiTaskProcessorDeviceWarning, systemImage: "exclamationmark.triangle", tone: .warning)
                .padding(.vertical, 12)
        }

        SettingRowFrame {
            SettingLabel(label: L10n.aiTaskProcessorCapabilityOnDeviceLabel, supportingText: onDeviceCapabilityText)
        }
        .accessibilityElement(children: .combine)
        SettingValueRow(
            label: L10n.aiTaskProcessorCapabilityPhotoLabel,
            value: mealEstimator.supportsPhotoInput ? L10n.aiTaskProcessorSupported : L10n.aiTaskProcessorNotSupported,
            isNumeric: false
        )
        SettingValueRow(
            label: L10n.aiTaskProcessorCapabilityPccLabel,
            value: mealEstimator.isPrivateCloudComputeAvailable
                ? L10n.aiTaskProcessorSupported : L10n.aiTaskProcessorNotSupported,
            isNumeric: false
        )
    }
}
