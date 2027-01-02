package it.attendance100.mybicocca.core.text

import android.content.Context
import dagger.hilt.android.qualifiers.ApplicationContext
import java.util.Locale
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class ContextStringResolver @Inject constructor(
    @ApplicationContext private val context: Context,
) : StringResolver {
    override fun getString(resId: Int): String = context.getString(resId)
    override fun getString(resId: Int, vararg formatArgs: Any): String =
        context.getString(resId, *formatArgs)

    override fun currentLocale(): Locale =
        context.resources.configuration.locales.get(0) ?: Locale.getDefault()
}
