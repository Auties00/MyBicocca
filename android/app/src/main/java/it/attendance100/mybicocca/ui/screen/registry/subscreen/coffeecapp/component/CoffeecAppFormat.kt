package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import it.attendance100.mybicocca.core.os.currentLocale
import java.math.BigDecimal
import java.math.RoundingMode
import java.text.NumberFormat
import java.util.Currency

/** Formats a Coffee cApp milli-euro amount as the app's current locale writes currency. */
@Composable
internal fun coffeecAppPrice(milliEuros: Long): String {
    val locale = currentLocale()
    return remember(milliEuros, locale) {
        // The app locale carries no country, so a bare currency instance would print the generic
        // "¤" placeholder instead of the euro sign.
        val format = NumberFormat.getCurrencyInstance(locale).apply {
            currency = Currency.getInstance("EUR")
            roundingMode = RoundingMode.HALF_UP
        }
        format.format(BigDecimal(milliEuros).movePointLeft(3))
    }
}
