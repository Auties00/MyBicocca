package it.attendance100.mybicocca.di

import android.content.Context
import android.content.SharedPreferences
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import it.attendance100.mybicocca.data.local.credentials.AndroidKeystoreAead
import it.attendance100.mybicocca.data.local.credentials.CredentialsStore
import it.attendance100.mybicocca.data.local.credentials.KeystoreEncryptedSharedPreferences
import javax.inject.Named
import javax.inject.Singleton

/**
 * Provides the encrypted SharedPreferences file backing the credentials and session stores:
 * values encrypted with Android Keystore AES-256-GCM (with preference key names bound as GCM AAD)
 * and keys hashed with SHA-256. The named binding keeps it from ever being confused with a plain
 * SharedPreferences injection.
 */
@Module
@InstallIn(SingletonComponent::class)
object CredentialsModule {

    @Provides
    @Singleton
    @Named(CredentialsStore.EncryptedPrefsName)
    fun provideEncryptedPrefs(@ApplicationContext context: Context): SharedPreferences {
        // Clean up any legacy EncryptedSharedPreferences / Tink file from prior installs so stale
        // unreadable ciphertext does not linger on disk.
        context.deleteSharedPreferences(LEGACY_ENCRYPTED_FILE)
        val backing = context.getSharedPreferences(ENCRYPTED_FILE, Context.MODE_PRIVATE)
        return KeystoreEncryptedSharedPreferences(backing, AndroidKeystoreAead())
    }

    private const val LEGACY_ENCRYPTED_FILE = "mybicocca_credentials"
    private const val ENCRYPTED_FILE = "mybicocca_credentials_v2"
}
