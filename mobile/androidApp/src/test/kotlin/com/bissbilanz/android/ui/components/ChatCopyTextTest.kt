package com.bissbilanz.android.ui.components

import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.message
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.text
import com.bissbilanz.api.generated.model.ChatMessagePart
import kotlin.test.Test
import kotlin.test.assertEquals

class ChatCopyTextTest {
    @Test
    fun inlineMarkersGoAndNumbersStayAsTheyAre() {
        assertEquals("Oats have 389 kcal and 1’240.5 g, −3 %.", ChatCopyText.plain("**Oats** have *389* `kcal` and 1’240.5 g, −3 %."))
        assertEquals("2 * 3 and a **bold", ChatCopyText.plain("2 \\* 3 and a **bold"))
    }

    @Test
    fun listsAndLineBreaksAreKept() {
        val markdown = "Breakfast:\nfor today\n- **Oats** 224 kcal\n- Yogurt\n  - Greek\n1. First\n2. Second\n\nThat's it."

        assertEquals(
            "Breakfast:\nfor today\n\n• Oats 224 kcal\n• Yogurt\n  • Greek\n1. First\n2. Second\n\nThat's it.",
            ChatCopyText.plain(markdown),
        )
    }

    @Test
    fun headingsQuotesCodeAndRulesReadAsText() {
        val markdown = "## Totals\n\n> Close to your goal\n\n---\n\n```\n1,240 kcal\n```\nDone"

        assertEquals("Totals\n\nClose to your goal\n\n1,240 kcal\n\nDone", ChatCopyText.plain(markdown))
    }

    @Test
    fun aLinkKeepsItsAddress() {
        assertEquals(
            "See USDA data (https://fdc.nal.usda.gov) or https://example.com.",
            ChatCopyText.plain("See [**USDA** data](https://fdc.nal.usda.gov) or https://example.com."),
        )
    }

    @Test
    fun aTableBecomesTabSeparatedRows() {
        val markdown = "Today:\n\n| Food | kcal |\n|---|--:|\n| Oats | 389 |\n| **Rice** | 130 |\n\nAll logged."

        assertEquals("Today:\n\nFood\tkcal\nOats\t389\nRice\t130\n\nAll logged.", ChatCopyText.plain(markdown))
    }

    @Test
    fun anAnswerCopiesItsTextPartsOnly() {
        val answer =
            message(
                "a1",
                "c1",
                "assistant",
                listOf(
                    ChatMessagePart(type = "tool", label = "Searching your foods", status = "ok"),
                    text("**Oats**: 389 kcal"),
                    text("  "),
                    ChatMessagePart(type = "action", label = "Deleting an entry"),
                    text("- Logged"),
                ),
            )

        assertEquals("Oats: 389 kcal\n\n• Logged", ChatCopyText.of(answer))
        assertEquals("", ChatCopyText.of(message("a2", "c1", "assistant", listOf(ChatMessagePart(type = "tool", label = "x")))))
    }

    @Test
    fun aUserMessageIsCopiedAsTyped() {
        val question =
            message("u1", "c1", "user", listOf(ChatMessagePart(type = "image", url = "/uploads/a.webp"), text("**2** eggs\n- and toast")))

        assertEquals("**2** eggs\n- and toast", ChatCopyText.of(question))
    }
}
