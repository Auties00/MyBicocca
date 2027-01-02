package it.attendance100.mybicocca.ui.screen.elearning.subscreen.quizDetail.component

import android.icu.text.MeasureFormat
import android.icu.util.Measure
import android.icu.util.MeasureUnit
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalConfiguration
import java.time.Duration

/**
 * A length of time in words and never longer than it is: whole minutes, and seconds under one.
 *
 * @param withHours An hour and more as that; otherwise in minutes too, as a quiz's time is given.
 */
@Composable
internal fun timeWords(time: Duration, withHours: Boolean = false): String {
    val seconds = time.seconds.coerceAtLeast(1)
    val hours = if (withHours) seconds / 3600 else 0
    val minutes = (seconds - hours * 3600) / 60
    val measures = listOfNotNull(
        Measure(hours, MeasureUnit.HOUR).takeIf { hours > 0 },
        Measure(minutes, MeasureUnit.MINUTE).takeIf { minutes > 0 },
        Measure(seconds, MeasureUnit.SECOND).takeIf { seconds < 60 },
    )
    return MeasureFormat.getInstance(LocalConfiguration.current.locales[0], MeasureFormat.FormatWidth.WIDE)
        .formatMeasures(*measures.toTypedArray())
}
