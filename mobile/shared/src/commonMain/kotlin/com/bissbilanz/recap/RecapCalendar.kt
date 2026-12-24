package com.bissbilanz.recap

object RecapCalendar {
    const val FIRST_YEAR = 2026
    const val MIN_LOGGED_DAYS = 60

    fun isUnlocked(
        year: Int,
        today: String,
    ): Boolean = year >= FIRST_YEAR && today >= "$year-12-31"

    fun isSettled(
        year: Int,
        today: String,
    ): Boolean = today > "${year + 1}-01-07"

    fun announcedYear(today: String): Int? {
        val year = today.take(4).toInt()
        if (isUnlocked(year, today)) return year
        return (year - 1).takeIf { today.substring(5, 7) == "01" && it >= FIRST_YEAR }
    }
}
