package com.bissbilanz.api

import com.bissbilanz.api.generated.model.ShoppingItem
import com.bissbilanz.api.generated.model.ShoppingItemResponse
import com.bissbilanz.api.generated.model.ShoppingItemUpdate
import com.bissbilanz.api.generated.model.ShoppingItemUpsert
import com.bissbilanz.api.generated.model.ShoppingListResponse
import com.bissbilanz.api.generated.model.ShoppingPref
import com.bissbilanz.api.generated.model.ShoppingPrefResponse
import com.bissbilanz.api.generated.model.ShoppingPrefSet
import com.bissbilanz.util.encodePartialUpdate
import kotlin.time.Clock
import kotlin.uuid.ExperimentalUuidApi
import kotlin.uuid.Uuid

interface ShoppingApi : ApiTransport {
    suspend fun getShoppingList(): ShoppingListResponse = get("/api/shopping")

    @OptIn(ExperimentalUuidApi::class)
    suspend fun upsertShoppingItem(
        item: ShoppingItemUpsert,
        idempotencyKey: String? = null,
        clientEditedAt: String? = null,
    ): ShoppingItem {
        val key = idempotencyKey ?: Uuid.random().toString()
        val editedAt = clientEditedAt ?: Clock.System.now().toString()
        val response: ShoppingItemResponse = post("/api/shopping/items", item, key, editedAt)
        return response.item
    }

    @OptIn(ExperimentalUuidApi::class)
    suspend fun updateShoppingItem(
        id: String,
        update: ShoppingItemUpdate,
        idempotencyKey: String? = null,
        clientEditedAt: String? = null,
        clearedKeys: Collection<String> = emptyList(),
    ): ShoppingItem {
        val key = idempotencyKey ?: Uuid.random().toString()
        val editedAt = clientEditedAt ?: Clock.System.now().toString()
        val response: ShoppingItemResponse =
            patchRawJson("/api/shopping/items/$id", json.encodePartialUpdate(update, clearedKeys).toString(), key, editedAt)
        return response.item
    }

    @OptIn(ExperimentalUuidApi::class)
    suspend fun deleteShoppingItem(
        id: String,
        idempotencyKey: String? = null,
        clientEditedAt: String? = null,
    ) {
        val key = idempotencyKey ?: Uuid.random().toString()
        val editedAt = clientEditedAt ?: Clock.System.now().toString()
        delete("/api/shopping/items/$id", key, editedAt)
    }

    /** A key in [clearedKeys] is forgotten, an absent one stays as it is. */
    @OptIn(ExperimentalUuidApi::class)
    suspend fun setShoppingPref(
        pref: ShoppingPrefSet,
        idempotencyKey: String? = null,
        clientEditedAt: String? = null,
        clearedKeys: Collection<String> = emptyList(),
    ): ShoppingPref {
        val key = idempotencyKey ?: Uuid.random().toString()
        val editedAt = clientEditedAt ?: Clock.System.now().toString()
        val response: ShoppingPrefResponse =
            putRawJson("/api/shopping/prefs", json.encodePartialUpdate(pref, clearedKeys).toString(), key, editedAt)
        return response.pref
    }
}
