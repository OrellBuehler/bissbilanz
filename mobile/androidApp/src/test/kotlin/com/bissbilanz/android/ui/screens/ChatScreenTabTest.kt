package com.bissbilanz.android.ui.screens

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.compose.runtime.remember
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.lifecycle.SavedStateHandle
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.chat.ChatDataRefresher
import com.bissbilanz.android.chat.ChatOutbox
import com.bissbilanz.android.chat.ChatPreferences
import com.bissbilanz.android.chat.ChatRunWatcher
import com.bissbilanz.android.chat.ViewedDiaryDay
import com.bissbilanz.android.navigation.PendingChatShare
import com.bissbilanz.android.navigation.Screen
import com.bissbilanz.android.navigation.tabReselections
import com.bissbilanz.android.navigation.tapTab
import com.bissbilanz.android.outbox.Outbox
import com.bissbilanz.android.ui.components.CHAT_SHARE_PICKER_TAG
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.detail
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.listItem
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.message
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.queued
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.run
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.text
import com.bissbilanz.android.ui.viewmodels.ChatViewModel
import com.bissbilanz.api.generated.model.ChatCapability
import com.bissbilanz.api.generated.model.Preferences
import com.bissbilanz.api.generated.model.PreferencesUpdate
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.repository.ChatRepository
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.sync.ConnectivityProvider
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.emptyFlow
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.koin.core.context.startKoin
import org.koin.core.context.stopKoin
import org.koin.core.module.dsl.viewModel
import org.koin.dsl.module
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlin.test.assertEquals
import kotlin.test.assertNull
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.preferences as accountPreferences

/**
 * A tap on the chat's own tab goes back to the conversation list as back does: the screen hears
 * the tap through its back stack entry ([tabReselections]) and closes the open conversation,
 * keeping what was typed into it. Also what the screen wires up around it: shared images, and
 * the messages that wait on a server with the queue.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = ChatScreenTabTest.TestApp::class)
class ChatScreenTabTest {
    class TestApp : Application()

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val conversations =
        MutableStateFlow(listOf(listItem("c1").copy(title = "Pasta plan"), listItem("c2").copy(title = "Breakfast ideas")))
    private lateinit var scope: CoroutineScope
    private lateinit var chat: ChatViewModel
    private lateinit var navController: NavHostController
    private lateinit var chatRepo: ChatRepository
    private val capability = MutableStateFlow<ChatCapability?>(null)
    private val cachedPreferences = MutableStateFlow<Preferences?>(null)
    private val prefsRepo: PreferencesRepository =
        mockk(relaxed = true) {
            every { chatCapability } returns capability
            every { preferences() } returns cachedPreferences
        }

    @Before
    fun setUp() {
        val app = compose.activity.application
        chatRepo =
            mockk(relaxed = true) {
                every { conversations } returns this@ChatScreenTabTest.conversations
            }
        coEvery { chatRepo.conversation(any()) } answers { detail(firstArg(), emptyList(), lastSeq = 0) }
        val errorReporter: ErrorReporter = mockk(relaxed = true)
        val refresher: ChatDataRefresher = mockk(relaxed = true)
        val watcher: ChatRunWatcher = mockk(relaxed = true)
        val appModeManager = AppModeManager(mockk(relaxed = true))
        val outbox: Outbox = mockk(relaxed = true) { every { items } returns MutableStateFlow(emptyList()) }
        coEvery { chatRepo.savedThread(any()) } returns null
        scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
        chat =
            ChatViewModel(
                chatRepo,
                prefsRepo,
                ChatOutbox(outbox, chatRepo, mockk(relaxed = true), watcher, mockk(relaxed = true), errorReporter, scope),
                watcher,
                refresher,
                ViewedDiaryDay(),
                mockk<ConnectivityProvider> { every { isOnline } returns MutableStateFlow(true) },
                appModeManager,
                errorReporter,
                SavedStateHandle(),
            )
        startKoin {
            modules(
                module {
                    single { appModeManager }
                    single { ChatPreferences(app) }
                    single { errorReporter }
                    viewModel { chat }
                },
            )
        }
    }

    @After
    fun tearDown() {
        stopKoin()
        scope.cancel()
    }

    private fun showChatTab() {
        compose.setContent {
            BissbilanzTheme {
                val nav = rememberNavController().also { navController = it }
                NavHost(nav, startDestination = Screen.Chat.route) {
                    composable(Screen.Chat.route) { entry ->
                        ChatScreen(nav, tabReselections = remember(entry) { entry.tabReselections() })
                    }
                }
            }
        }
        compose.waitForIdle()
    }

    private fun tapChatTab() {
        compose.runOnUiThread { navController.tapTab(Screen.Chat.route, listOf(Screen.Chat.route)) }
        compose.waitForIdle()
    }

    @Test
    fun aTapOnTheChatTabGoesBackToTheList() {
        showChatTab()
        compose.runOnUiThread {
            chat.open("c1")
            chat.updateDraft("Half a portion")
        }
        compose.waitForIdle()
        compose.onNodeWithText("Breakfast ideas").assertDoesNotExist()

        tapChatTab()

        assertNull(chat.state.value.openId)
        compose.onNodeWithText("Breakfast ideas").assertExists()
        compose.onNodeWithText("Pasta plan").assertExists()
        assertEquals("Half a portion", chat.draftFor("c1"))
    }

    @Test
    fun aTapWithNoListToGoBackToKeepsTheNewChat() {
        conversations.value = emptyList()
        showChatTab()
        compose.runOnUiThread { chat.startNew("Hello") }
        compose.waitForIdle()
        val open = chat.state.value.openId

        tapChatTab()

        assertEquals(open, chat.state.value.openId)
    }

    @Test
    fun theMenuSetsWhatRunsWithoutAskingOnAServerThatKnowsIt() {
        showChatTab()
        compose.onNodeWithContentDescription("More actions").performClick()
        compose.onNodeWithText("About the assistant").assertExists()
        compose.onNodeWithText("Approvals").assertDoesNotExist()

        cachedPreferences.value = accountPreferences()
        compose.waitForIdle()
        compose.onNodeWithText("Approvals").performClick()
        compose.waitForIdle()
        compose.onNodeWithText("Make many changes at once").performScrollTo().performClick()
        compose.waitForIdle()

        coVerify(exactly = 1) { prefsRepo.updatePreferences(PreferencesUpdate(chatAutoApproveBulkChanges = true), emptySet()) }
    }

    @Test
    fun sharedImagesAskForTheChatAndGoToThePickedOne() {
        showChatTab()
        compose.runOnUiThread { PendingChatShare.request(PendingChatShare.Request(listOf(byteArrayOf(1)))) }
        compose.waitForIdle()
        compose.onNodeWithText("Add photos to chat").assertExists()

        // The list behind the sheet shows the same chats.
        compose.onNode(hasText("Breakfast ideas") and hasAnyAncestor(hasTestTag(CHAT_SHARE_PICKER_TAG))).performClick()
        compose.waitForIdle()

        assertEquals("c2", chat.state.value.openId)
        assertEquals(1, chat.attachments.value.size)
        compose.onNodeWithText("Add photos to chat").assertDoesNotExist()
    }

    @Test
    fun aQueuingServerShowsWhatWaitsAndKeepsSendBesideStop() {
        capability.value = ChatCapability(available = true, queue = true)
        every { chatRepo.follow(any(), any(), any()) } returns emptyFlow()
        coEvery { chatRepo.conversation("c1") } returns
            detail(
                "c1",
                listOf(message("u1", "c1", "user", listOf(text("Log my lunch")))),
                lastSeq = 1,
                activeRun = run("running", "c1"),
                queued = listOf(queued("q1", "c1")),
            )
        showChatTab()
        compose.runOnUiThread { chat.open("c1") }
        compose.waitForIdle()

        compose.onNode(hasText("And a coffee") and hasText("Queued")).assertExists()
        compose.onNodeWithContentDescription("Stop the answer").assertExists()
        compose.onNodeWithContentDescription("Send").assertDoesNotExist()

        compose.runOnUiThread { chat.setDraft("And a tea") }
        compose.waitForIdle()
        compose.onNodeWithContentDescription("Send").assertExists()

        compose.onNode(hasText("Remove") and hasClickAction()).performClick()
        compose.waitForIdle()

        coVerify { chatRepo.removeQueued("c1", "q1") }
        compose.onNodeWithText("And a coffee").assertDoesNotExist()
    }
}
