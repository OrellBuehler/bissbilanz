package com.bissbilanz.util

import kotlin.test.Test
import kotlin.test.assertEquals

class NameMatchTest {
    @Test
    fun asciiStaysAsItIsForLikeToFoldItsCase() {
        assertEquals("Oat milk", caseInsensitiveNamePattern("Oat milk"))
    }

    @Test
    fun likesWildcardsAndTheEscapeCharacterAreMatchedLiterally() {
        assertEquals("100\\% juice\\_x\\\\y", caseInsensitiveNamePattern("100% juice_x\\y"))
    }

    @Test
    fun everyOtherCharacterMatchesOneCharacterOfAnyCase() {
        assertEquals("_pfel", caseInsensitiveNamePattern("Äpfel"))
        assertEquals("Cr_me br_l_e", caseInsensitiveNamePattern("Crème brûlée"))
        assertEquals("Tea _", caseInsensitiveNamePattern("Tea 🍵"))
    }
}
