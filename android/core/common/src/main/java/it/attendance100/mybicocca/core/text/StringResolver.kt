package it.attendance100.mybicocca.core.text

import androidx.annotation.StringRes
import java.util.Locale

/**
 * Abstraction for string resource resolution, allowing use cases and domain components to
 * score or resolve localized strings without depending directly on Android `Context` or
 * Hilt `@ApplicationContext`.
 */
interface StringResolver {
    fun getString(@StringRes resId: Int): String
    fun getString(@StringRes resId: Int, vararg formatArgs: Any): String

    /**
     * The [Locale] strings are actually resolved in. Callers that cache resolved strings should
     * key on this — not [Locale.getDefault] — so the cache tracks the same configuration the
     * resolution reads from and stays consistent across per-app language changes.
     */
    fun currentLocale(): Locale
}
