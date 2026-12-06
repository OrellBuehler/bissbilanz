package com.bissbilanz.util

/**
 * A LIKE pattern (with `\` as the escape character) that matches [name] in any case. SQLite's
 * LIKE folds ASCII letters only, so every other character is a single-character wildcard here:
 * the pattern finds "Äpfel" for "äpfel" (and also "Apfel"), and the caller keeps the rows whose
 * name equals [name] ignoring case.
 */
fun caseInsensitiveNamePattern(name: String): String =
    buildString {
        var i = 0
        while (i < name.length) {
            val c = name[i]
            when {
                c == '\\' || c == '%' || c == '_' -> append('\\').append(c)
                c.code < 128 -> append(c)
                else -> {
                    append('_')
                    if (c.isHighSurrogate() && i + 1 < name.length && name[i + 1].isLowSurrogate()) i++
                }
            }
            i++
        }
    }
