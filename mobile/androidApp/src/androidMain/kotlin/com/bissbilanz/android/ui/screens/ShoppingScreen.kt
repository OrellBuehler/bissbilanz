package com.bissbilanz.android.ui.screens

import android.content.Context
import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.IosShare
import androidx.compose.material.icons.filled.MoreHoriz
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.navigation.NAV_KEY_LIST_CREATED
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.CreateListSheet
import com.bissbilanz.android.ui.components.DialogAction
import com.bissbilanz.android.ui.components.DialogActionTone
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.LedgerAlertDialog
import com.bissbilanz.android.ui.components.LedgerCheckbox
import com.bissbilanz.android.ui.components.LedgerDropdownMenu
import com.bissbilanz.android.ui.components.LedgerSearchField
import com.bissbilanz.android.ui.components.NAME_INPUT_LIMIT
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.SectionTextAction
import com.bissbilanz.android.ui.components.ShoppingItemSheet
import com.bissbilanz.android.ui.components.amountText
import com.bissbilanz.android.ui.components.ledgerMenuItemColors
import com.bissbilanz.android.ui.components.planRangeLabel
import com.bissbilanz.android.ui.components.planWeekday
import com.bissbilanz.android.ui.components.shortMealName
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.ShoppingViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.mealplan.PlanItem
import com.bissbilanz.mealplan.ShoppingSection
import com.bissbilanz.mealplan.orderBrand
import org.koin.androidx.compose.koinViewModel

private const val CAPTION_PARTS = 3

/** The shopping list: what to order first, then the way through the shop. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ShoppingScreen(
    navController: NavController,
    showBack: Boolean,
) {
    val viewModel: ShoppingViewModel = koinViewModel()
    val state by viewModel.state.collectAsStateWithLifecycle()
    val message by viewModel.message.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }
    var showMenu by remember { mutableStateOf(false) }
    var showCreate by rememberSaveable { mutableStateOf(false) }
    var confirmClear by rememberSaveable { mutableStateOf(false) }
    var editingId by rememberSaveable { mutableStateOf<String?>(null) }
    var text by rememberSaveable { mutableStateOf("") }
    val context = LocalContext.current
    val created = stringResource(R.string.create_list_created)

    UiMessageSnackbar(message, snackbarHostState, viewModel::clearMessage)
    LaunchedEffect(viewModel) { viewModel.refresh() }
    LaunchedEffect(Unit) {
        val entry = navController.currentBackStackEntry ?: return@LaunchedEffect
        if (entry.savedStateHandle.remove<Boolean>(NAV_KEY_LIST_CREATED) == true) snackbarHostState.showSnackbar(created)
    }

    val departments = departmentNames()
    val shareTitle = stringResource(R.string.shopping_title)
    val share = stringResource(R.string.shopping_share)
    val shareLines = state?.sections?.let { shareText(shareTitle, it, departments) }

    Scaffold(
        topBar = {
            AppTopBar(
                title = stringResource(R.string.shopping_title),
                eyebrow = state?.period?.let { planRangeLabel(it.first, it.second) },
                onBack = if (showBack) ({ navController.popBackStack() }) else null,
                actions = {
                    HeaderIconAction(
                        Icons.Default.IosShare,
                        share,
                        { shareLines?.let { shareList(context, share, it) } },
                        enabled = (state?.open ?: 0) > 0,
                    )
                    HeaderIconAction(Icons.Default.MoreHoriz, stringResource(R.string.meal_plan_more), { showMenu = true })
                    LedgerDropdownMenu(expanded = showMenu, onDismissRequest = { showMenu = false }) {
                        listOf(
                            R.string.shopping_create_from_plan to { showCreate = true },
                            R.string.shopping_remove_done to { viewModel.removeDone() },
                            R.string.shopping_clear to { confirmClear = true },
                        ).forEach { (label, action) ->
                            DropdownMenuItem(
                                text = { Text(stringResource(label)) },
                                onClick = {
                                    showMenu = false
                                    action()
                                },
                                colors = ledgerMenuItemColors(),
                            )
                        }
                    }
                },
            )
        },
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
    ) { padding ->
        val shown = state ?: return@Scaffold
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding).testTag("shoppingList"),
            contentPadding =
                PaddingValues(start = Dimens.ScreenPadding, end = Dimens.ScreenPadding, bottom = Dimens.ScreenPadding * 2),
        ) {
            item(key = "add") {
                LedgerSearchField(
                    value = text,
                    onValueChange = { text = it.take(NAME_INPUT_LIMIT) },
                    placeholder = stringResource(R.string.shopping_add),
                    leadingIcon = Icons.Default.Add,
                    keyboardOptions =
                        KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done),
                    // Keeps the keyboard up, so several things can be typed one after the other.
                    keyboardActions =
                        KeyboardActions(onDone = {
                            viewModel.add(text)
                            text = ""
                        }),
                    modifier = Modifier.fillMaxWidth().padding(top = 8.dp).testTag("shoppingAdd"),
                )
            }
            if (shown.open + shown.done == 0) {
                item(key = "empty") { EmptyList(onCreate = { showCreate = true }) }
            } else {
                item(key = "counts") {
                    Row(modifier = Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                        Count(stringResource(R.string.shopping_open, shown.open))
                        Count(stringResource(R.string.shopping_done, shown.done))
                    }
                }
            }
            shown.sections.forEach { section ->
                item(key = "header-${section.category}") {
                    val brand = orderBrand(section.category)
                    SectionHeader(
                        sectionTitle(section.category, departments),
                        modifier = Modifier.padding(top = 22.dp),
                    ) {
                        if (brand != null) {
                            SectionTextAction(stringResource(R.string.shopping_ordered), {
                                viewModel.setChecked(section.items.map { it.id }, true)
                            })
                        }
                    }
                }
                items(section.items, key = { it.id }) { item ->
                    ItemRow(
                        item,
                        onToggle = { viewModel.setChecked(listOf(item.id), it) },
                        onEdit = { editingId = item.id },
                        onStillHave = { viewModel.stillHave(item.id) },
                        onDelete = { viewModel.delete(listOf(item.id)) },
                    )
                }
            }
        }
    }

    state?.sections?.flatMap { it.items }?.firstOrNull { it.id == editingId }?.let { item ->
        ShoppingItemSheet(
            item = item,
            departments = departments,
            onDismiss = { editingId = null },
            onSave = { name, amount, unit, count, category ->
                viewModel.edit(item, name, amount, unit, count, category)
                editingId = null
            },
        )
    }

    if (showCreate) {
        CreateListSheet(
            shownWeek = null,
            onDismiss = { showCreate = false },
            onCreated = {
                showCreate = false
                viewModel.announce(R.string.create_list_created)
            },
        )
    }

    if (confirmClear) {
        LedgerAlertDialog(
            onDismissRequest = { confirmClear = false },
            title = stringResource(R.string.shopping_clear),
            text = stringResource(R.string.shopping_clear_confirm),
            confirmButton = {
                DialogAction(stringResource(R.string.shopping_clear), onClick = {
                    confirmClear = false
                    viewModel.clearList()
                })
            },
            dismissButton = {
                DialogAction(stringResource(R.string.dialog_cancel), { confirmClear = false }, tone = DialogActionTone.Dismiss)
            },
        )
    }
}

@Composable
private fun Count(text: String) {
    Text(text, style = Ledger.type.label, color = Ledger.colors.secondary)
}

@Composable
private fun EmptyList(onCreate: () -> Unit) {
    Column(
        modifier = Modifier.fillMaxWidth().padding(top = 48.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text(stringResource(R.string.shopping_empty), style = Ledger.type.body, color = Ledger.colors.secondary)
        PrimaryButton(stringResource(R.string.shopping_create_from_plan), onCreate)
    }
}

@Composable
private fun ItemRow(
    item: PlanItem,
    onToggle: (Boolean) -> Unit,
    onEdit: () -> Unit,
    onStillHave: () -> Unit,
    onDelete: () -> Unit,
) {
    var showMenu by remember { mutableStateOf(false) }
    val colors = Ledger.colors
    val ink = if (item.checked) colors.tertiary else colors.ink
    val secondary = if (item.checked) colors.tertiary else colors.secondary
    val decoration = if (item.checked) TextDecoration.LineThrough else null
    val caption = itemCaption(item)
    Column {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Row(
                modifier =
                    Modifier
                        .weight(1f)
                        .heightIn(min = 52.dp)
                        .toggleable(item.checked, role = Role.Checkbox, onValueChange = onToggle)
                        .padding(vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                LedgerCheckbox(checked = item.checked)
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(item.name, style = Ledger.type.body, color = ink, textDecoration = decoration)
                    if (caption.isNotEmpty()) Text(caption, style = Ledger.type.label, color = secondary)
                }
                Text(amountText(item.amount, item.unit, item.count), style = Ledger.type.rowValue, color = secondary)
            }
            Column {
                HeaderIconAction(
                    Icons.Default.MoreHoriz,
                    stringResource(R.string.shopping_item_actions, item.name),
                    { showMenu = true },
                    tint = colors.tertiary,
                )
                LedgerDropdownMenu(expanded = showMenu, onDismissRequest = { showMenu = false }) {
                    listOfNotNull(
                        R.string.action_edit to onEdit,
                        (R.string.shopping_still_have to onStillHave).takeIf { item.fromPlan },
                        R.string.action_delete to onDelete,
                    ).forEach { (label, action) ->
                        DropdownMenuItem(
                            text = { Text(stringResource(label)) },
                            onClick = {
                                showMenu = false
                                action()
                            },
                            colors = ledgerMenuItemColors(),
                        )
                    }
                }
            }
        }
        HairlineRule()
    }
}

/** What an item is for: the dishes and meals, the first three of them. */
@Composable
private fun itemCaption(item: PlanItem): String {
    if (!item.fromPlan) return stringResource(R.string.shopping_added_by_you)
    val parts =
        item.uses
            .map { it.name ?: "${planWeekday(it.date)} ${shortMealName(it.mealType)}" }
            .distinct()
    return parts.take(CAPTION_PARTS).joinToString(", ") + if (parts.size > CAPTION_PARTS) ", …" else ""
}

@Composable
internal fun departmentNames(): Map<String, String> =
    mapOf(
        "produce" to stringResource(R.string.shopping_department_produce),
        "bakery" to stringResource(R.string.shopping_department_bakery),
        "chilled" to stringResource(R.string.shopping_department_chilled),
        "frozen" to stringResource(R.string.shopping_department_frozen),
        "pantry" to stringResource(R.string.shopping_department_pantry),
        "drinks" to stringResource(R.string.shopping_department_drinks),
        "snacks" to stringResource(R.string.shopping_department_snacks),
        "household" to stringResource(R.string.shopping_department_household),
        "other" to stringResource(R.string.shopping_department_other),
    )

@Composable
private fun sectionTitle(
    category: String,
    departments: Map<String, String>,
): String {
    val brand = orderBrand(category) ?: return departments[category] ?: category
    return stringResource(R.string.shopping_order_from, brand)
}

/** The open items as plain text: the title, then each group with its lines. */
@Composable
private fun shareText(
    title: String,
    sections: List<ShoppingSection>,
    departments: Map<String, String>,
): String {
    val groups =
        sections.mapNotNull { section ->
            val open = section.items.filterNot { it.checked }
            if (open.isEmpty()) return@mapNotNull null
            val lines =
                open.map { item ->
                    val amount = amountText(item.amount, item.unit, item.count)
                    if (amount.isEmpty()) "- ${item.name}" else "- ${item.name}, $amount"
                }
            (listOf(sectionTitle(section.category, departments)) + lines).joinToString("\n")
        }
    return (listOf(title) + groups).joinToString("\n\n")
}

private fun shareList(
    context: Context,
    title: String,
    text: String,
) {
    val send =
        Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, text)
        }
    context.startActivity(Intent.createChooser(send, title))
}
