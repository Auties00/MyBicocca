package it.attendance100.mybicocca.data.local.credentials

import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlin.io.encoding.Base64
import kotlin.io.encoding.ExperimentalEncodingApi

/**
 * Authenticated encryption primitive used by [KeystoreEncryptedSharedPreferences].
 * Factored as an interface so production uses the hardware-backed Android Keystore while
 * pure-JVM / Robolectric tests can exercise the exact same AES-256-GCM wire format.
 */
interface PreferencesAead {
    fun encrypt(plaintext: ByteArray, associatedData: ByteArray): ByteArray
    fun decrypt(ciphertext: ByteArray, associatedData: ByteArray): ByteArray
}

/**
 * Android Keystore-backed AES-256-GCM implementation.
 *
 * Wire format: `[version: 1B (=1)][ivLength: 1B (=12)][iv: 12B][ciphertext + 16B GCM auth tag]`.
 * Each encryption lets the Keystore generate a fresh random IV (`setRandomizedEncryptionRequired(true)`),
 * and binds the preference key as GCM AAD to prevent ciphertext transplantation across keys.
 */
class AndroidKeystoreAead(
    private val keyAlias: String = DEFAULT_KEY_ALIAS,
) : PreferencesAead {

    private val keyLock = Any()

    override fun encrypt(plaintext: ByteArray, associatedData: ByteArray): ByteArray {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateSecretKey())
        cipher.updateAAD(associatedData)
        val iv = cipher.iv
        require(iv.size in 1..255) { "Unexpected GCM IV length: ${iv.size}" }
        val encrypted = cipher.doFinal(plaintext)
        return ByteArray(2 + iv.size + encrypted.size).apply {
            this[0] = FORMAT_VERSION
            this[1] = iv.size.toByte()
            System.arraycopy(iv, 0, this, 2, iv.size)
            System.arraycopy(encrypted, 0, this, 2 + iv.size, encrypted.size)
        }
    }

    override fun decrypt(ciphertext: ByteArray, associatedData: ByteArray): ByteArray {
        if (ciphertext.size < 2 + MIN_GCM_TAG_BYTES) {
            throw GeneralSecurityException("Ciphertext too short")
        }
        if (ciphertext[0] != FORMAT_VERSION) {
            throw GeneralSecurityException("Unsupported ciphertext version: ${ciphertext[0]}")
        }
        val ivLen = ciphertext[1].toInt() and 0xFF
        if (ciphertext.size < 2 + ivLen + MIN_GCM_TAG_BYTES) {
            throw GeneralSecurityException("Truncated ciphertext payload")
        }
        val cipher = Cipher.getInstance(TRANSFORMATION)
        val spec = GCMParameterSpec(GCM_TAG_BITS, ciphertext, 2, ivLen)
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateSecretKey(), spec)
        cipher.updateAAD(associatedData)
        return cipher.doFinal(ciphertext, 2 + ivLen, ciphertext.size - 2 - ivLen)
    }

    private fun getOrCreateSecretKey(): SecretKey {
        synchronized(keyLock) {
            val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
            (keyStore.getKey(keyAlias, null) as? SecretKey)?.let { return it }

            val keyGenerator = KeyGenerator.getInstance(
                KeyProperties.KEY_ALGORITHM_AES,
                ANDROID_KEYSTORE,
            )
            val spec = KeyGenParameterSpec.Builder(
                keyAlias,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(AES_KEY_BITS)
                .setRandomizedEncryptionRequired(true)
                .build()
            keyGenerator.init(spec)
            return keyGenerator.generateKey()
        }
    }

    companion object {
        const val DEFAULT_KEY_ALIAS = "mybicocca_credentials_aes256_gcm_v1"
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val AES_KEY_BITS = 256
        private const val GCM_TAG_BITS = 128
        private const val MIN_GCM_TAG_BYTES = GCM_TAG_BITS / 8
        private const val FORMAT_VERSION: Byte = 1
    }
}

/**
 * Drop-in [SharedPreferences] wrapper that encrypts every value with AES-256-GCM via
 * [PreferencesAead] and hashes key names with SHA-256 so neither plaintext keys nor values
 * are stored on disk. Replaces the deprecated `androidx.security:security-crypto` / Tink stack.
 */
class KeystoreEncryptedSharedPreferences(
    private val delegate: SharedPreferences,
    private val aead: PreferencesAead = AndroidKeystoreAead(),
) : SharedPreferences {

    override fun getAll(): Map<String, *> {
        // Key names are one-way hashed on disk, so enumeration of original keys is not supported.
        return emptyMap<String, Any?>()
    }

    override fun getString(key: String?, defValue: String?): String? {
        if (key == null) return defValue
        val payload = readDecrypted(key) ?: return defValue
        return if (payload.type == TYPE_STRING) payload.readString() else defValue
    }

    override fun getStringSet(key: String?, defValues: MutableSet<String>?): MutableSet<String>? {
        if (key == null) return defValues
        val payload = readDecrypted(key) ?: return defValues
        if (payload.type != TYPE_STRING_SET) return defValues
        val count = payload.stream.readInt()
        val result = LinkedHashSet<String>(count)
        repeat(count) { result.add(payload.readString()) }
        return result
    }

    override fun getInt(key: String?, defValue: Int): Int {
        if (key == null) return defValue
        val payload = readDecrypted(key) ?: return defValue
        return if (payload.type == TYPE_INT) payload.stream.readInt() else defValue
    }

    override fun getLong(key: String?, defValue: Long): Long {
        if (key == null) return defValue
        val payload = readDecrypted(key) ?: return defValue
        return if (payload.type == TYPE_LONG) payload.stream.readLong() else defValue
    }

    override fun getFloat(key: String?, defValue: Float): Float {
        if (key == null) return defValue
        val payload = readDecrypted(key) ?: return defValue
        return if (payload.type == TYPE_FLOAT) payload.stream.readFloat() else defValue
    }

    override fun getBoolean(key: String?, defValue: Boolean): Boolean {
        if (key == null) return defValue
        val payload = readDecrypted(key) ?: return defValue
        return if (payload.type == TYPE_BOOLEAN) payload.stream.readBoolean() else defValue
    }

    override fun contains(key: String?): Boolean {
        if (key == null) return false
        return delegate.contains(hashKey(key))
    }

    override fun edit(): SharedPreferences.Editor = EncryptedEditor(delegate.edit())

    override fun registerOnSharedPreferenceChangeListener(
        listener: SharedPreferences.OnSharedPreferenceChangeListener?,
    ) {
        if (listener != null) delegate.registerOnSharedPreferenceChangeListener(listener)
    }

    override fun unregisterOnSharedPreferenceChangeListener(
        listener: SharedPreferences.OnSharedPreferenceChangeListener?,
    ) {
        if (listener != null) delegate.unregisterOnSharedPreferenceChangeListener(listener)
    }

    @OptIn(ExperimentalEncodingApi::class)
    private fun readDecrypted(key: String): DecryptedPayload? {
        val encoded = delegate.getString(hashKey(key), null) ?: return null
        return try {
            val raw = Base64.Default.decode(encoded)
            val plain = aead.decrypt(raw, key.toByteArray(Charsets.UTF_8))
            if (plain.isEmpty()) return null
            val stream = DataInputStream(ByteArrayInputStream(plain, 1, plain.size - 1))
            DecryptedPayload(plain[0], stream)
        } catch (_: GeneralSecurityException) {
            null
        } catch (_: IllegalArgumentException) {
            null
        } catch (_: Exception) {
            null
        }
    }

    @OptIn(ExperimentalEncodingApi::class)
    private fun encryptEntry(key: String, type: Byte, writeBody: DataOutputStream.() -> Unit): String {
        val baos = ByteArrayOutputStream()
        baos.write(type.toInt())
        DataOutputStream(baos).use(writeBody)
        val encrypted = aead.encrypt(baos.toByteArray(), key.toByteArray(Charsets.UTF_8))
        return Base64.Default.encode(encrypted)
    }

    @OptIn(ExperimentalEncodingApi::class)
    private fun hashKey(key: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest("$KEY_HASH_PREFIX$key".toByteArray(Charsets.UTF_8))
        return UrlSafeNoPadBase64.encode(digest)
    }

    private class DecryptedPayload(
        val type: Byte,
        val stream: DataInputStream,
    ) {
        fun readString(): String {
            val len = stream.readInt()
            val bytes = ByteArray(len)
            stream.readFully(bytes)
            return String(bytes, Charsets.UTF_8)
        }
    }

    private inner class EncryptedEditor(
        private val delegateEditor: SharedPreferences.Editor,
    ) : SharedPreferences.Editor {

        override fun putString(key: String?, value: String?): SharedPreferences.Editor {
            if (key == null) return this
            if (value == null) return remove(key)
            val bytes = value.toByteArray(Charsets.UTF_8)
            val encrypted = encryptEntry(key, TYPE_STRING) {
                writeInt(bytes.size)
                write(bytes)
            }
            delegateEditor.putString(hashKey(key), encrypted)
            return this
        }

        override fun putStringSet(key: String?, values: MutableSet<String>?): SharedPreferences.Editor {
            if (key == null) return this
            if (values == null) return remove(key)
            val encrypted = encryptEntry(key, TYPE_STRING_SET) {
                writeInt(values.size)
                for (item in values) {
                    val bytes = item.toByteArray(Charsets.UTF_8)
                    writeInt(bytes.size)
                    write(bytes)
                }
            }
            delegateEditor.putString(hashKey(key), encrypted)
            return this
        }

        override fun putInt(key: String?, value: Int): SharedPreferences.Editor {
            if (key == null) return this
            val encrypted = encryptEntry(key, TYPE_INT) { writeInt(value) }
            delegateEditor.putString(hashKey(key), encrypted)
            return this
        }

        override fun putLong(key: String?, value: Long): SharedPreferences.Editor {
            if (key == null) return this
            val encrypted = encryptEntry(key, TYPE_LONG) { writeLong(value) }
            delegateEditor.putString(hashKey(key), encrypted)
            return this
        }

        override fun putFloat(key: String?, value: Float): SharedPreferences.Editor {
            if (key == null) return this
            val encrypted = encryptEntry(key, TYPE_FLOAT) { writeFloat(value) }
            delegateEditor.putString(hashKey(key), encrypted)
            return this
        }

        override fun putBoolean(key: String?, value: Boolean): SharedPreferences.Editor {
            if (key == null) return this
            val encrypted = encryptEntry(key, TYPE_BOOLEAN) { writeBoolean(value) }
            delegateEditor.putString(hashKey(key), encrypted)
            return this
        }

        override fun remove(key: String?): SharedPreferences.Editor {
            if (key != null) delegateEditor.remove(hashKey(key))
            return this
        }

        override fun clear(): SharedPreferences.Editor {
            delegateEditor.clear()
            return this
        }

        override fun commit(): Boolean = delegateEditor.commit()

        override fun apply() {
            delegateEditor.apply()
        }
    }

    private companion object {
        @OptIn(ExperimentalEncodingApi::class)
        val UrlSafeNoPadBase64 = Base64.UrlSafe.withPadding(Base64.PaddingOption.ABSENT)
        const val KEY_HASH_PREFIX = "mybicocca.enc.v1:"
        const val TYPE_STRING: Byte = 1
        const val TYPE_STRING_SET: Byte = 2
        const val TYPE_INT: Byte = 3
        const val TYPE_LONG: Byte = 4
        const val TYPE_FLOAT: Byte = 5
        const val TYPE_BOOLEAN: Byte = 6
    }
}
