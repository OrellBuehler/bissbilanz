import SwiftUI

struct EnhanceFoodsView: View {
    @Environment(FoodEnrichmentController.self) private var controller
    @Environment(AppModeManager.self) private var appMode
    @Environment(ConnectivityMonitor.self) private var connectivity
    @Environment(\.scenePhase) private var scenePhase

    private struct ScreenTrigger: Equatable {
        let online: Bool
        let active: Bool
    }

    private var isActiveScene: Bool {
        scenePhase == .active
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                // Title in the content, like the label sweep beside it.
                VStack(alignment: .leading, spacing: 8) {
                    LedgerTitle(L10n.enhanceFoods)
                    Text(L10n.enhanceFoodsExplanation(genericFoods: controller.checksGenericFoods))
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if !connectivity.isOnline {
                    LedgerFormNote(L10n.enhanceFoodsOffline, systemImage: "wifi.slash")
                }
                if appMode.isLocal {
                    localContent
                } else {
                    serverContent
                }
                if let notice = controller.notice {
                    LedgerFormNote(
                        L10n.enhanceFoodsNotice(notice),
                        tint: Ledger.warning,
                        systemImage: "exclamationmark.triangle"
                    )
                }
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, 12)
            .padding(.bottom, 24)
        }
        .ledgerScreenBackground()
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: ScreenTrigger(online: connectivity.isOnline, active: isActiveScene)) {
            if isActiveScene {
                await controller.refreshForScreen()
            }
        }
        .task(id: controller.shouldPoll && isActiveScene) {
            if controller.shouldPoll, isActiveScene {
                await controller.pollWhileActive()
            }
        }
    }

    private var startDisabled: Bool {
        controller.isSubmitting || controller.isSweepRunning || !connectivity.isOnline
    }

    @ViewBuilder
    private var serverContent: some View {
        if let status = controller.status {
            if let job = status.job, job.phase.isActive {
                EnhanceRunningSection(
                    title: L10n.enhanceFoodsJobProgress(job),
                    detail: nil,
                    fraction: Self.fraction(job.processed, of: job.total),
                    counts: L10n.enhanceFoodsCounts(updated: job.updated, notFound: job.notFound, failed: job.failed),
                    note: L10n.enhanceFoodsServerNote
                )
                EnhanceStopButton(isDisabled: controller.isSubmitting) {
                    Task { await controller.cancelJob() }
                }
            } else {
                EnhanceIdleSection(
                    candidates: status.candidates > 0
                        ? L10n.enhanceFoodsCandidates(status.candidates)
                        : L10n.enhanceFoodsNone(genericFoods: status.checksGenericFoods),
                    summary: status.job.map { Self.lastRunText($0) },
                    counts: status.job.map {
                        L10n.enhanceFoodsCounts(updated: $0.updated, notFound: $0.notFound, failed: $0.failed)
                    }
                )
                EnhanceStartButton(systemImage: "wand.and.stars", isDisabled: status.candidates == 0 || startDisabled) {
                    Task { await controller.startJob() }
                }
            }
        } else if connectivity.isOnline, !controller.loadFailed {
            EnhanceLoadingRow()
        }
        if controller.loadFailed {
            EnhanceLoadFailed(isOnline: connectivity.isOnline) {
                Task { await controller.refreshForScreen() }
            }
        }
    }

    @ViewBuilder
    private var localContent: some View {
        let sweep = controller.sweep
        if sweep.state == .running {
            EnhanceRunningSection(
                title: L10n.enhanceFoodsProgress(sweep.done, sweep.total),
                detail: Self.sweepDetail(sweep),
                fraction: Self.fraction(sweep.done, of: sweep.total),
                counts: L10n.enhanceFoodsCounts(updated: sweep.updated, notFound: sweep.notFound, failed: sweep.failed),
                note: L10n.enhanceFoodsDeviceNote
            )
            EnhanceStopButton(isDisabled: controller.isSubmitting) {
                controller.stopLocalSweep()
            }
        } else {
            EnhanceIdleSection(
                candidates: controller.localCandidateCount.map {
                    $0 > 0 ? L10n.enhanceFoodsCandidates($0) : L10n.enhanceFoodsNone(genericFoods: false)
                },
                isLoading: controller.localCandidateCount == nil && !controller.loadFailed,
                summary: Self.sweepSummary(sweep),
                counts: L10n.enhanceFoodsCounts(updated: sweep.updated, notFound: sweep.notFound, failed: sweep.failed)
            )
            EnhanceStartButton(
                systemImage: "wand.and.stars",
                isDisabled: (controller.localCandidateCount ?? 0) == 0 || startDisabled
            ) {
                controller.startLocalSweep()
            }
        }
        if controller.loadFailed {
            EnhanceLoadFailed(isOnline: connectivity.isOnline) {
                Task { await controller.refreshForScreen() }
            }
        }
    }

    nonisolated static func fraction(_ done: Int, of total: Int) -> Double {
        guard total > 0 else { return 0 }
        return min(1, max(0, Double(done) / Double(total)))
    }

    nonisolated static func lastRunText(_ job: FoodEnrichmentJob) -> String {
        let locale = Locale(identifier: L10n.currentLocale.rawValue)
        let date = job.finishedAt
            .flatMap(DateFormatting.isoDateTime(from:))
            .map { $0.formatted(Date.FormatStyle(date: .abbreviated, time: .shortened, locale: locale)) }
        switch job.phase {
        case .cancelled:
            return L10n.enhanceFoodsLastCancelled(date: date, processed: job.processed, total: job.total)
        case .failed:
            return L10n.enhanceFoodsLastFailed(date: date, processed: job.processed, total: job.total)
        case .queued, .running, .completed, .unknown:
            return L10n.enhanceFoodsLastCompleted(date: date, processed: job.processed)
        }
    }

    nonisolated static func sweepDetail(_ sweep: LocalSweepProgress) -> String? {
        sweep.isWaiting ? L10n.enhanceFoodsWaiting : sweep.currentFoodName
    }

    nonisolated static func sweepSummary(_ sweep: LocalSweepProgress) -> String? {
        switch sweep.state {
        case .idle, .running:
            return nil
        case .completed:
            return L10n.enhanceFoodsLastCompleted(date: nil, processed: sweep.done)
        case .stopped:
            return L10n.enhanceFoodsLastCancelled(date: nil, processed: sweep.done, total: sweep.total)
        case .failed:
            return L10n.enhanceFoodsLastFailed(date: nil, processed: sweep.done, total: sweep.total)
        case .offline:
            return sweep.total > 0 ? L10n.enhanceFoodsLastOffline(processed: sweep.done, total: sweep.total) : nil
        }
    }
}

// MARK: - Sweep pieces

// The status ledgers of the bulk food sweeps, shared by Enhance Foods and the
// label sweep (`LabelUnlabeledFoodsView`).

/// A sweep in progress: a spinner beside what it is doing, the thin progress
/// bar, the mono counts, and where the work happens.
struct EnhanceRunningSection: View {
    let title: String
    var detail: String?
    let fraction: Double
    var counts: String?
    let note: String

    var body: some View {
        LedgerFormSection(L10n.ledgerStatusGroup, footer: note, endsOnRow: true) {
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    ProgressView()
                    VStack(alignment: .leading, spacing: 2) {
                        Text(title)
                            .ledgerType(.bodyDense)
                            .foregroundStyle(Ledger.ink)
                        if let detail {
                            Text(detail)
                                .ledgerType(.label)
                                .foregroundStyle(Ledger.secondary)
                                .lineLimit(1)
                        }
                    }
                }
                ProgressView(value: fraction)
                if let counts {
                    Text(counts)
                        .ledgerType(.meta)
                        .foregroundStyle(Ledger.secondary)
                }
            }
            .padding(.vertical, 14)
            .ledgerDivider()
        }
    }
}

/// A sweep at rest: how many items are waiting, and how the last run went.
/// The counts appear only with a summary of a past run.
struct EnhanceIdleSection: View {
    let candidates: String?
    var isLoading = false
    var summary: String?
    var counts: String?
    var summaryTint: Color = Ledger.secondary
    var summaryImage: String?

    var body: some View {
        LedgerFormSection(L10n.ledgerStatusGroup, endsOnRow: true) {
            if let candidates {
                Text(candidates)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.ink)
                    .padding(.vertical, 12)
                    .frame(maxWidth: .infinity, minHeight: Ledger.Metric.rowHeight, alignment: .leading)
                    .ledgerDivider()
            } else if isLoading {
                EnhanceLoadingRow()
                    .padding(.vertical, 6)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .ledgerDivider()
            }
            if let summary {
                VStack(alignment: .leading, spacing: 4) {
                    LedgerFormNote(summary, tint: summaryTint, systemImage: summaryImage)
                    if let counts {
                        Text(counts)
                            .ledgerType(.meta)
                            .foregroundStyle(Ledger.secondary)
                    }
                }
                .padding(.vertical, 12)
                .ledgerDivider()
            }
        }
    }
}

/// "Loading…" with the spinner, while the status has not arrived.
struct EnhanceLoadingRow: View {
    var body: some View {
        HStack(spacing: 12) {
            ProgressView()
            Text(L10n.loading)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.secondary)
        }
        .frame(minHeight: Ledger.Metric.rowHeight)
    }
}

/// The status failed to load: said in the destructive colour, with Retry.
struct EnhanceLoadFailed: View {
    let isOnline: Bool
    let onRetry: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            LedgerFormNote(L10n.enhanceFoodsLoadFailed, tint: Ledger.destructive, systemImage: "exclamationmark.circle")
            Button(L10n.retry, action: onRetry)
                .buttonStyle(.ledgerSecondary)
                .disabled(!isOnline)
        }
    }
}

/// Starts a sweep: the wide primary button.
struct EnhanceStartButton: View {
    let systemImage: String
    let isDisabled: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Label(L10n.enhanceFoodsStart, systemImage: systemImage)
        }
        .buttonStyle(.ledgerPrimaryWide)
        .controlSize(.large)
        .disabled(isDisabled)
    }
}

/// Stops a sweep: the wide outline in the destructive colour.
struct EnhanceStopButton: View {
    let isDisabled: Bool
    let action: () -> Void

    var body: some View {
        Button(role: .destructive, action: action) {
            Label(L10n.enhanceFoodsStop, systemImage: "stop.circle")
        }
        .buttonStyle(.ledgerSecondaryWide)
        .controlSize(.large)
        .disabled(isDisabled)
    }
}
