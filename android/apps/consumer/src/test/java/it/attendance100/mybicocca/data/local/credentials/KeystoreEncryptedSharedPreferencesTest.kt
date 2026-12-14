package it.attendance100.mybicocca.data.local.credentials

import android.content.SharedPreferences
import androidx.core.content.edit
import com.google.common.truth.Truth.assertThat
import dagger.Lazy
import it.attendance100.mybicocca.domain.model.account.AccountId
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.security.GeneralSecurityException
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.spec.GCMParameterSpec

class KeystoreEncryptedSharedPreferencesTest {

    private class JvmAesGcmAead : PreferencesAead {
        private val key = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()
        private val rng = SecureRandom()

        override fun encrypt(plaintext: ByteArray, associatedData: ByteArray): ByteArray {
            val iv = ByteArray(12).also(rng::nextBytes)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, iv))
            cipher.updateAAD(associatedData)
            val ct = cipher.doFinal(plaintext)
            return ByteArray(2 + iv.size + ct.size).apply {
                this[0] = 1
                this[1] = iv.size.toByte()
                System.arraycopy(iv, 0, this, 2, iv.size)
                System.arraycopy(ct, 0, this, 2 + iv.size, ct.size)
            }
        }

        override fun decrypt(ciphertext: ByteArray, associatedData: ByteArray): ByteArray {
            if (ciphertext.size < 2 + 12 + 16 || ciphertext[0] != 1.toByte()) {
                throw GeneralSecurityException("Invalid ciphertext")
            }
            val ivLen = ciphertext[1].toInt() and 0xFF
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, ciphertext, 2, ivLen))
            cipher.updateAAD(associatedData)
            return cipher.doFinal(ciphertext, 2 + ivLen, ciphertext.size - 2 - ivLen)
        }
    }

    private class InMemorySharedPreferences : SharedPreferences {
        val backing = linkedMapOf<String, Any?>()

        override fun getAll(): MutableMap<String, *> = backing.toMutableMap()
        override fun getString(key: String?, defValue: String?): String? =
            (backing[key] as? String) ?: defValue
        @Suppress("UNCHECKED_CAST")
        override fun getStringSet(key: String?, defValues: MutableSet<String>?): MutableSet<String>? =
            (backing[key] as? MutableSet<String>) ?: defValues
        override fun getInt(key: String?, defValue: Int): Int = (backing[key] as? Int) ?: defValue
        override fun getLong(key: String?, defValue: Long): Long = (backing[key] as? Long) ?: defValue
        override fun getFloat(key: String?, defValue: Float): Float = (backing[key] as? Float) ?: defValue
        override fun getBoolean(key: String?, defValue: Boolean): Boolean =
            (backing[key] as? Boolean) ?: defValue
        override fun contains(key: String?): Boolean = backing.containsKey(key)
        override fun edit(): SharedPreferences.Editor = object : SharedPreferences.Editor {
            private val pending = linkedMapOf<String, Any?>()
            private var clearAll = false

            override fun putString(key: String?, value: String?) = apply { if (key != null) pending[key] = value }
            override fun putStringSet(key: String?, values: MutableSet<String>?) = apply { if (key != null) pending[key] = values }
            override fun putInt(key: String?, value: Int) = apply { if (key != null) pending[key] = value }
            override fun putLong(key: String?, value: Long) = apply { if (key != null) pending[key] = value }
            override fun putFloat(key: String?, value: Float) = apply { if (key != null) pending[key] = value }
            override fun putBoolean(key: String?, value: Boolean) = apply { if (key != null) pending[key] = value }
            override fun remove(key: String?) = apply { if (key != null) pending[key] = null }
            override fun clear() = apply { clearAll = true }
            override fun commit(): Boolean {
                if (clearAll) backing.clear()
                for ((k, v) in pending) {
                    if (v == null) backing.remove(k) else backing[k] = v
                }
                return true
            }
            override fun apply() { commit() }
        }
        override fun registerOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit
        override fun unregisterOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit
    }

    @Test
    fun `round-trips all primitive types and hides plaintext keys and values`() {
        val raw = InMemorySharedPreferences()
        val prefs = KeystoreEncryptedSharedPreferences(raw, JvmAesGcmAead())

        prefs.edit {
            putString("secret_token", "my-bearer-value")
            putInt("count", 42)
            putLong("ts", 1_700_000_000_000L)
            putFloat("ratio", 3.5f)
            putBoolean("enabled", true)
            putStringSet("roles", linkedSetOf("student", "admin"))
        }

        assertThat(prefs.getString("secret_token", null)).isEqualTo("my-bearer-value")
        assertThat(prefs.getInt("count", -1)).isEqualTo(42)
        assertThat(prefs.getLong("ts", -1L)).isEqualTo(1_700_000_000_000L)
        assertThat(prefs.getFloat("ratio", -1f)).isEqualTo(3.5f)
        assertThat(prefs.getBoolean("enabled", false)).isTrue()
        assertThat(prefs.getStringSet("roles", null)).containsExactly("student", "admin")
        assertThat(prefs.contains("secret_token")).isTrue()

        // Plaintext keys and values must never appear in backing storage.
        assertThat(raw.backing.keys).doesNotContain("secret_token")
        assertThat(raw.backing.values.joinToString()).doesNotContain("my-bearer-value")
    }

    @Test
    fun `fresh random IV produces distinct ciphertext for identical values`() {
        val raw = InMemorySharedPreferences()
        val prefs = KeystoreEncryptedSharedPreferences(raw, JvmAesGcmAead())

        prefs.edit { putString("k", "same-secret") }
        val firstCiphertext = raw.backing.values.single() as String

        prefs.edit { putString("k", "same-secret") }
        val secondCiphertext = raw.backing.values.single() as String

        assertThat(secondCiphertext).isNotEqualTo(firstCiphertext)
        assertThat(prefs.getString("k", null)).isEqualTo("same-secret")
    }

    @Test
    fun `rejects ciphertext transplanted under another key via GCM AAD`() {
        val raw = InMemorySharedPreferences()
        val prefs = KeystoreEncryptedSharedPreferences(raw, JvmAesGcmAead())

        prefs.edit {
            putString("keyA", "valueA")
            putString("keyB", "valueB")
        }
        val keys = raw.backing.keys.toList()
        val swapped = raw.backing[keys[0]]
        raw.backing[keys[1]] = swapped

        // Whichever key received the other key's ciphertext fails GCM AAD verification.
        val readA = prefs.getString("keyA", null)
        val readB = prefs.getString("keyB", null)
        assertThat(listOf(readA, readB)).contains(null)
    }

    @Test
    fun `tampered ciphertext returns default value without throwing`() {
        val raw = InMemorySharedPreferences()
        val prefs = KeystoreEncryptedSharedPreferences(raw, JvmAesGcmAead())

        prefs.edit { putString("pw", "hunter2") }
        val hashedKey = raw.backing.keys.single()
        val encoded = raw.backing[hashedKey] as String
        val tampered = encoded.dropLast(4) + "AAAA"
        raw.backing[hashedKey] = tampered

        assertThat(prefs.getString("pw", "fallback")).isEqualTo("fallback")
    }

    @Test
    fun `integrates with CredentialsStore save, read, and delete`() = runTest {
        val raw = InMemorySharedPreferences()
        val prefs = KeystoreEncryptedSharedPreferences(raw, JvmAesGcmAead())
        val store = CredentialsStore(Lazy { prefs })
        val accountId = AccountId("acc-1")

        store.save(accountId, AccountCredentials("m.rossi", "s3cr3t"))
        assertThat(store.read(accountId)).isEqualTo(AccountCredentials("m.rossi", "s3cr3t"))

        store.delete(accountId)
        assertThat(store.read(accountId)).isNull()
    }
}
