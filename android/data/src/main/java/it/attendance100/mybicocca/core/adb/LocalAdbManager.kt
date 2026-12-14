package it.attendance100.mybicocca.core.adb

import android.content.Context
import android.os.Build
import io.github.muntashirakon.adb.AbsAdbConnectionManager
import java.security.PrivateKey
import java.security.cert.Certificate

/** The local ADB client for the device's own Wireless Debugging daemon. */
class LocalAdbManager private constructor(context: Context) : AbsAdbConnectionManager() {

    private val keyMaterial: AdbKeyMaterial = AdbKeyStore.loadOrCreate(context)

    init {
        setApi(Build.VERSION.SDK_INT)
    }

    override fun getPrivateKey(): PrivateKey = keyMaterial.privateKey

    override fun getCertificate(): Certificate = keyMaterial.certificate

    override fun getDeviceName(): String = "MyBicocca"

    companion object {
        @Volatile
        private var instance: LocalAdbManager? = null

        fun getInstance(context: Context): LocalAdbManager =
            instance ?: synchronized(this) {
                instance ?: LocalAdbManager(context.applicationContext).also { instance = it }
            }
    }
}
