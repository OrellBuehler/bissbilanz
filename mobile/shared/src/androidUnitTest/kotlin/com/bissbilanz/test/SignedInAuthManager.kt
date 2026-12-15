package com.bissbilanz.test

import com.bissbilanz.auth.AuthManager
import io.mockk.every
import io.mockk.mockk

/** A relaxed [AuthManager] that has a sign-in stored, without which the API client sends nothing. */
fun signedInAuthManager(): AuthManager =
    mockk(relaxed = true) {
        every { hasStoredTokens() } returns true
    }
