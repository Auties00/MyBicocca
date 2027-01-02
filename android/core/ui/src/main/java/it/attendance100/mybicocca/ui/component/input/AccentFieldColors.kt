package it.attendance100.mybicocca.ui.component.input

import androidx.compose.material3.DatePickerColors
import androidx.compose.material3.DatePickerDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.TextFieldColors
import androidx.compose.runtime.Composable
import it.attendance100.mybicocca.ui.theme.accentMark
import it.attendance100.mybicocca.ui.theme.accentText

/** An outlined field's own colors, with the accent of a focused one in tones that can be read. */
@Composable
fun accentFieldColors(): TextFieldColors {
    val scheme = MaterialTheme.colorScheme
    return OutlinedTextFieldDefaults.colors(
        focusedBorderColor = scheme.accentMark(),
        focusedLabelColor = scheme.accentText(),
        cursorColor = scheme.accentMark(),
    )
}

/** A date picker's own colors, with today and this year in a tone that can be read. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun accentDatePickerColors(): DatePickerColors {
    val accent = MaterialTheme.colorScheme.accentText()
    return DatePickerDefaults.colors(
        currentYearContentColor = accent,
        todayContentColor = accent,
        todayDateBorderColor = accent,
    )
}
