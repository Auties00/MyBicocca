package it.attendance100.mybicocca.data.local.credentials

import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import androidx.core.content.edit
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import java.io.File

/**
 * Carries the credentials, sessions and service accounts of installs from before the Keystore
 * store (Tink's EncryptedSharedPreferences in [LEGACY_FILE]) into the new store, then deletes the
 * old file. Without it an update would keep the accounts but drop what signs them in.
 */
object LegacyCredentialsMigration {

    private const val TAG = "LegacyCredentials"
    private const val LEGACY_FILE = "mybicocca_credentials"

    fun run(context: Context, target: SharedPreferences) {
        if (!legacyFile(context).exists()) return
        try {
            val legacy = EncryptedSharedPreferences.create(
                context,
                LEGACY_FILE,
                MasterKey.Builder(context).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build(),
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
            )
            val entries = legacy.all
            target.edit(commit = true) {
                entries.forEach { (key, value) ->
                    // A value already written by the new store is newer than the legacy one.
                    if (target.contains(key)) return@forEach
                    @Suppress("UNCHECKED_CAST")
                    when (value) {
                        is String -> putString(key, value)
                        is Boolean -> putBoolean(key, value)
                        is Int -> putInt(key, value)
                        is Long -> putLong(key, value)
                        is Float -> putFloat(key, value)
                        is Set<*> -> putStringSet(key, value as Set<String>)
                    }
                }
            }
            Log.i(TAG, "Moved ${entries.size} entries to the Keystore store")
        } catch (e: Exception) {
            // An unreadable file (e.g. its Keystore key is gone) cannot be recovered; the user signs in again.
            Log.w(TAG, "Could not read the legacy credentials", e)
        }
        context.deleteSharedPreferences(LEGACY_FILE)
    }

    private fun legacyFile(context: Context) = File(context.applicationInfo.dataDir, "shared_prefs/$LEGACY_FILE.xml")
}
