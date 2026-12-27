import Foundation
import Observation
import SwiftData

/// Local-first repository for the shopping list and what it remembers. Every write
/// lands in SwiftData and is queued; in Local mode the store is all there is.
@MainActor
@Observable
final class ShoppingRepository {
    private let context: ModelContext
    private let api: BissbilanzAPI
    private let appMode: AppModeManager
    private let syncManager: SyncManager

    /// Bumped on every change, see `MealPlanRepository.revision`.
    private(set) var revision = 0

    init(context: ModelContext, api: BissbilanzAPI, appMode: AppModeManager, syncManager: SyncManager) {
        self.context = context
        self.api = api
        self.appMode = appMode
        self.syncManager = syncManager
    }

    // MARK: - Reads (local)

    func items() -> [ShoppingItem] {
        _ = revision
        return PlanStore.items(in: context)
    }

    func prefs() -> [ShoppingPref] {
        _ = revision
        return PlanStore.prefs(in: context)
    }

    // MARK: - Refresh (API → store)

    func refresh() async throws {
        guard !appMode.isLocal else { return }
        let fetched = try await api.getShoppingList()

        let unsyncedItems = syncManager.unsyncedIds(table: "shopping_items")
        let itemIds = Set(fetched.items.map(\.id))
        for item in PlanStore.items(in: context) where !itemIds.contains(item.id) && !unsyncedItems.contains(item.id) {
            PlanStore.delete(.item, key: item.id, in: context)
        }
        for item in fetched.items where !unsyncedItems.contains(item.id) {
            PlanStore.put(item, in: context)
        }

        let unsyncedPrefs = syncManager.unsyncedIds(table: "shopping_prefs")
        let prefKeys = Set(fetched.prefs.map(\.key))
        for pref in PlanStore.prefs(in: context)
            where !prefKeys.contains(pref.key) && !unsyncedPrefs.contains(pref.key)
        {
            PlanStore.delete(.pref, key: pref.key, in: context)
        }
        for pref in fetched.prefs where !unsyncedPrefs.contains(pref.key) {
            PlanStore.put(pref, in: context)
        }
        save()
    }

    // MARK: - Writes (local first + queued upload)

    func add(_ item: ShoppingItem) {
        var item = item
        let now = DateFormatting.isoDateTimeString(from: Date())
        item.createdAt = item.createdAt ?? now
        item.updatedAt = now
        PlanStore.put(item, in: context)
        save()
        syncManager.enqueue(.upsertShoppingItem(body: ShoppingItemUpsert(item: item)))
    }

    func update(id: String, _ update: ShoppingItemUpdate) throws {
        guard let existing = PlanStore.item(id: id, in: context) else { throw APIError.notFound }
        var item = try JSONPatch.merged(
            ShoppingItem.self, base: existing, patch: JSONPatch.dictionary(of: update)
        )
        item.updatedAt = DateFormatting.isoDateTimeString(from: Date())
        PlanStore.put(item, in: context)
        save()
        syncManager.enqueue(.updateShoppingItem(id: id, body: update))
    }

    func setChecked(_ checked: Bool, id: String) {
        _ = try? update(id: id, ShoppingItemUpdate(checked: checked))
    }

    func delete(id: String) {
        PlanStore.delete(.item, key: id, in: context)
        save()
        syncManager.removeParked(table: "shopping_items", affectedId: id)
        syncManager.enqueue(.deleteShoppingItem(id: id))
    }

    func removeDone() {
        for item in items() where item.checked {
            delete(id: item.id)
        }
    }

    func clear() {
        for item in items() {
            delete(id: item.id)
        }
    }

    /// An absent field keeps what is remembered, `.some(nil)` forgets it.
    func setPref(_ change: ShoppingPrefSet) {
        var pref = PlanStore.pref(key: change.key, in: context) ?? ShoppingPref(key: change.key)
        if let name = change.name { pref.name = name }
        if let category = change.category { pref.category = category }
        if let pantry = change.pantry { pref.pantry = pantry }
        PlanStore.put(pref, in: context)
        save()
        syncManager.enqueue(.setShoppingPref(body: change))
    }

    /// Writes what rebuilding the list from the plan changed.
    func apply(_ changes: ShoppingListChanges) {
        for id in changes.remove {
            delete(id: id)
        }
        for item in changes.create {
            add(item)
        }
        for item in changes.update {
            _ = try? update(id: item.id, ShoppingItemUpdate(
                name: item.name, key: item.key, amount: .some(item.amount), unit: .some(item.unit),
                count: .some(item.count), category: item.category, uses: item.uses
            ))
        }
    }

    private func save() {
        context.saveReportingFailure("ShoppingRepository.save")
        revision += 1
    }
}
