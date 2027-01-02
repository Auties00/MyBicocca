package it.attendance100.mybicocca.core.text

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource

@Composable
fun UiText.asString(): String = when (this) {
    is UiText.DynamicString -> value
    is UiText.StringResource -> if (args.isEmpty()) {
        stringResource(resId)
    } else {
        stringResource(resId, *args.toTypedArray())
    }

    is UiText.Composite -> {
        val result = StringBuilder()
        for (i in items.indices) {
            if (i > 0) result.append(separator)
            result.append(items[i].asString())
        }
        result.toString()
    }
}
