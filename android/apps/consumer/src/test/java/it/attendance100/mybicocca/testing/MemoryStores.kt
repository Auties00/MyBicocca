package it.attendance100.mybicocca.testing

import android.content.SharedPreferences
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import java.util.concurrent.ConcurrentHashMap

/** Preferences that live as long as the test, in place of the encrypted file. */
class MemoryPrefs : SharedPreferences {
    private val values = ConcurrentHashMap<String, Any>()
    fun keys(): Set<String> = values.keys.toSortedSet()
    override fun getAll(): MutableMap<String, *> = values.toMutableMap()
    override fun getString(key: String?, defValue: String?): String? = values[key!!] as? String ?: defValue
    override fun getStringSet(key: String?, defValues: MutableSet<String>?): MutableSet<String>? = defValues
    override fun getInt(key: String?, defValue: Int): Int = values[key!!] as? Int ?: defValue
    override fun getLong(key: String?, defValue: Long): Long = values[key!!] as? Long ?: defValue
    override fun getFloat(key: String?, defValue: Float): Float = values[key!!] as? Float ?: defValue
    override fun getBoolean(key: String?, defValue: Boolean): Boolean = values[key!!] as? Boolean ?: defValue
    override fun contains(key: String?): Boolean = values.containsKey(key!!)
    override fun registerOnSharedPreferenceChangeListener(l: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit
    override fun unregisterOnSharedPreferenceChangeListener(l: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit
    override fun edit(): SharedPreferences.Editor = object : SharedPreferences.Editor {
        private val pending = mutableMapOf<String, Any?>()
        private fun put(key: String?, v: Any?) = apply { pending[key!!] = v }
        override fun putString(key: String?, value: String?) = put(key, value)
        override fun putStringSet(key: String?, values: MutableSet<String>?) = this
        override fun putInt(key: String?, value: Int) = put(key, value)
        override fun putLong(key: String?, value: Long) = put(key, value)
        override fun putFloat(key: String?, value: Float) = put(key, value)
        override fun putBoolean(key: String?, value: Boolean) = put(key, value)
        override fun remove(key: String?) = put(key, null)
        override fun clear() = apply { this@MemoryPrefs.values.clear() }
        override fun commit(): Boolean { apply(); return true }
        override fun apply() { pending.forEach { (k, v) -> if (v == null) values.remove(k) else values[k] = v } }
    }
}

class MemoryDataStore(initial: Preferences) : DataStore<Preferences> {
    private val state = MutableStateFlow(initial)
    override val data: Flow<Preferences> = state
    override suspend fun updateData(transform: suspend (t: Preferences) -> Preferences): Preferences =
        transform(state.value).also { state.value = it }
}
