package com.bissbilanz.android.ui.components

import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.repository.DeleteOutcome

/**
 * Mirrors the web's ForceDeleteDialog for a food: a delete that came back blocked (still-
 * referenced diary entries, recipes or supplements) is confirmed explicitly instead of
 * being queued unconditionally and dead-lettered on the server's 409. "Delete anyway" is
 * disabled, with the reason spelled out, when forcing cannot work — the food is a recipe's
 * only ingredient or a supplement still uses it. [onShowUsage] lists what uses it.
 */
@Composable
fun ForceDeleteDialog(
    outcome: DeleteOutcome.Blocked,
    onShowUsage: () -> Unit,
    onConfirm: () -> Unit,
    onCancel: () -> Unit,
) {
    val recipeCount = outcome.recipeCount ?: 0
    val supplementCount = outcome.supplementIngredientCount ?: 0
    val entriesText = pluralStringResource(R.plurals.usage_entries_count, outcome.entryCount, outcome.entryCount)
    val recipesText = pluralStringResource(R.plurals.usage_recipes_count, recipeCount, recipeCount)
    val supplementsText = pluralStringResource(R.plurals.usage_supplements_count, supplementCount, supplementCount)
    val message =
        when {
            outcome.forceUnavailable ->
                stringResource(R.string.delete_conflict_summary, entriesText, recipesText, supplementsText)
            outcome.entryCount > 0 && recipeCount > 0 ->
                stringResource(R.string.delete_conflict_entries_and_recipes, entriesText, recipesText)
            recipeCount > 0 -> pluralStringResource(R.plurals.delete_conflict_recipes, recipeCount, recipeCount)
            else -> pluralStringResource(R.plurals.delete_conflict_entries, outcome.entryCount, outcome.entryCount)
        }
    val reason =
        when {
            outcome.lastIngredientRecipes.isNotEmpty() ->
                stringResource(
                    R.string.delete_conflict_last_ingredient,
                    outcome.lastIngredientRecipes.joinToString { "\"${it.name}\"" },
                )
            supplementCount > 0 -> pluralStringResource(R.plurals.delete_conflict_supplements, supplementCount, supplementCount)
            else -> null
        }
    LedgerAlertDialog(
        onDismissRequest = onCancel,
        title = stringResource(R.string.delete_conflict_title),
        body = {
            Text(message)
            if (reason != null) {
                Text(reason, color = Ledger.colors.destructive)
            }
            LinkAction(text = stringResource(R.string.where_used_title_used), icon = null, onClick = onShowUsage)
        },
        confirmButton = {
            TertiaryButton(
                text = stringResource(R.string.action_delete_anyway),
                onClick = onConfirm,
                enabled = !outcome.forceUnavailable,
                color = Ledger.colors.destructive,
            )
        },
        dismissButton = { DialogAction(stringResource(R.string.dialog_cancel), onCancel, tone = DialogActionTone.Dismiss) },
    )
}

/**
 * A recipe that is logged in diary entries cannot be deleted — there is no "delete
 * anyway". The user is pointed at the entries ([onShowUsage]) to remove or change first.
 */
@Composable
fun RecipeDeleteBlockedDialog(
    outcome: DeleteOutcome.Blocked,
    onShowUsage: () -> Unit,
    onDismiss: () -> Unit,
) {
    LedgerAlertDialog(
        onDismissRequest = onDismiss,
        title = stringResource(R.string.recipe_delete_blocked_title),
        body = { Text(stringResource(R.string.recipe_delete_blocked_text, outcome.entryCount)) },
        confirmButton = { TertiaryButton(text = stringResource(R.string.where_used_title_logged), onClick = onShowUsage) },
        dismissButton = { DialogAction(stringResource(R.string.dialog_ok), onDismiss, tone = DialogActionTone.Dismiss) },
    )
}
