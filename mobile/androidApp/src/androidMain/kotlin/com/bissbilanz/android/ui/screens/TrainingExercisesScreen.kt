package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.EmptyState
import com.bissbilanz.android.ui.components.HeaderTextAction
import com.bissbilanz.android.ui.components.LoadingScreen
import com.bissbilanz.android.ui.components.SettingActionRow
import com.bissbilanz.android.ui.components.training.ExerciseDetails
import com.bissbilanz.android.ui.components.training.ExercisePicker
import com.bissbilanz.android.ui.components.training.OwnExerciseSheet
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.TrainingViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.android.ui.viewmodels.library
import org.koin.androidx.compose.koinViewModel

/** Every exercise to look up: the catalogue and the user's own ones. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TrainingExercisesScreen(navController: NavController) {
    val viewModel: TrainingViewModel = koinViewModel()
    val library = viewModel.library()
    val sessions by viewModel.sessions.collectAsStateWithLifecycle()
    val message by viewModel.message.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }
    var newName by rememberSaveable { mutableStateOf<String?>(null) }

    UiMessageSnackbar(message, snackbarHostState, viewModel::clearMessage)

    fun open(id: String) = navController.navigate("training/exercise/$id") { launchSingleTop = true }

    Scaffold(
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
        topBar = {
            AppTopBar(
                title = stringResource(R.string.training_exercises),
                onBack = { navController.popBackStack() },
                actions = { HeaderTextAction(stringResource(R.string.training_new_exercise), { newName = "" }) },
            )
        },
    ) { padding ->
        if (library == null) {
            LoadingScreen()
        } else {
            ExercisePicker(
                library = library,
                sessions = sessions.orEmpty(),
                onPick = { open(it.info.id) },
                onCreate = { newName = it },
                withRemoved = true,
                modifier = Modifier.fillMaxSize().padding(padding).padding(top = 4.dp),
            )
        }
    }

    newName?.let { name ->
        if (library != null) {
            OwnExerciseSheet(
                library = library,
                exercise = null,
                initialName = name,
                onSave = { exercise ->
                    viewModel.saveExercise(exercise) {
                        newName = null
                        open(exercise.id)
                    }
                },
                onDismiss = { newName = null },
            )
        }
    }
}

/** One exercise: how it is done, its muscles, the last workouts with it, and an own one's edits. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TrainingExerciseScreen(
    exerciseId: String,
    navController: NavController,
) {
    val viewModel: TrainingViewModel = koinViewModel()
    val library = viewModel.library()
    val howTo by viewModel.howTo.collectAsStateWithLifecycle()
    val sessions by viewModel.sessions.collectAsStateWithLifecycle()
    val exercises by viewModel.ownExercises.collectAsStateWithLifecycle()
    val message by viewModel.message.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }
    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()
    var editing by rememberSaveable { mutableStateOf(false) }

    UiMessageSnackbar(message, snackbarHostState, viewModel::clearMessage)

    val own = exercises?.firstOrNull { it.id == exerciseId }
    val entry = library?.get(exerciseId)

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
        topBar = {
            AppTopBar(
                title = entry?.info?.name.orEmpty(),
                eyebrow = own?.let { stringResource(R.string.training_own) },
                scrollBehavior = scrollBehavior,
                onBack = { navController.popBackStack() },
                actions = {
                    if (own != null) HeaderTextAction(stringResource(R.string.training_edit), { editing = true })
                },
            )
        },
    ) { padding ->
        if (library == null) {
            LoadingScreen()
        } else if (entry == null) {
            EmptyState(stringResource(R.string.training_search_empty))
        } else {
            Column(
                modifier =
                    Modifier
                        .fillMaxSize()
                        .padding(padding)
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = Dimens.ScreenPadding)
                        .padding(top = 4.dp, bottom = Dimens.ScreenPadding),
                verticalArrangement = Arrangement.spacedBy(Dimens.CardGap),
            ) {
                ExerciseDetails(
                    exerciseId = exerciseId,
                    library = library,
                    howTo = howTo,
                    sessions = sessions.orEmpty(),
                    onOpenSession = { navController.navigate("training/session/$it") { launchSingleTop = true } },
                )
                if (own != null) {
                    SettingActionRow(
                        label = stringResource(if (own.archived) R.string.training_restore else R.string.training_archive),
                        onClick = { viewModel.saveExercise(own.copy(archived = !own.archived)) },
                        color = if (own.archived) Ledger.colors.accent else Ledger.colors.destructive,
                        supportingText = if (own.archived) null else stringResource(R.string.training_archive_hint),
                        divider = false,
                    )
                }
            }
        }
    }

    if (editing && own != null && library != null) {
        OwnExerciseSheet(
            library = library,
            exercise = own,
            initialName = own.name,
            onSave = { exercise -> viewModel.saveExercise(exercise.copy(archived = own.archived)) { editing = false } },
            onDismiss = { editing = false },
        )
    }
}
