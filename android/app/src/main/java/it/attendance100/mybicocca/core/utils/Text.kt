package it.attendance100.mybicocca.core.utils

import java.util.Locale
import kotlin.math.abs

// extend String class to implement a function that returns the string with the first letter capitalized
fun String.capitalizeString(): String {
    return this.replaceFirstChar { if (it.isLowerCase()) it.titlecase() else it.toString() }
}

fun Int.toOrdinal(locale: Locale = Locale.getDefault()): String = when (locale.language) {
    "it" -> "$this\u00BA"
    "en" -> {
        val mod100 = abs(this % 100)
        val suffix = if (mod100 in 11..13) {
            "th"
        } else {
            when (abs(this % 10)) {
                1 -> "st"
                2 -> "nd"
                3 -> "rd"
                else -> "th"
            }
        }
        "$this$suffix"
    }
    else -> "$this."
}