package it.attendance100.mybicocca.core.adb

import android.content.Context
import org.bouncycastle.asn1.x500.X500Name
import org.bouncycastle.cert.jcajce.JcaX509CertificateConverter
import org.bouncycastle.cert.jcajce.JcaX509v3CertificateBuilder
import org.bouncycastle.jce.provider.BouncyCastleProvider
import org.bouncycastle.operator.jcajce.JcaContentSignerBuilder
import java.io.File
import java.math.BigInteger
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.PrivateKey
import java.security.SecureRandom
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.security.spec.PKCS8EncodedKeySpec
import java.util.Date

data class AdbKeyMaterial(
    val privateKey: PrivateKey,
    val certificate: X509Certificate,
)

/**
 * The ADB identity this app pairs with the device's own Wireless Debugging service. The same pair
 * must survive relaunches, or every pairing would start from scratch; it lives in app-private
 * storage and is regenerated together if either half is unreadable.
 */
object AdbKeyStore {
    private const val PRIVATE_KEY_FILE = "adb_private_key.pk8"
    private const val CERTIFICATE_FILE = "adb_cert.der"

    fun loadOrCreate(context: Context): AdbKeyMaterial {
        val dir = context.applicationContext.filesDir
        val keyFile = File(dir, PRIVATE_KEY_FILE)
        val certFile = File(dir, CERTIFICATE_FILE)

        if (keyFile.exists() && certFile.exists()) {
            runCatching {
                val privateKey = KeyFactory.getInstance("RSA")
                    .generatePrivate(PKCS8EncodedKeySpec(keyFile.readBytes()))
                val certificate = certFile.inputStream().use { input ->
                    CertificateFactory.getInstance("X.509")
                        .generateCertificate(input) as X509Certificate
                }
                return AdbKeyMaterial(privateKey, certificate)
            }
            keyFile.delete()
            certFile.delete()
        }

        val generated = generateNewKeyMaterial()
        keyFile.writeBytes(generated.privateKey.encoded)
        certFile.writeBytes(generated.certificate.encoded)
        return generated
    }

    private fun generateNewKeyMaterial(): AdbKeyMaterial {
        val random = SecureRandom()
        val keyPair = KeyPairGenerator.getInstance("RSA").apply {
            initialize(2048, random)
        }.generateKeyPair()

        val now = System.currentTimeMillis()
        // Clock-skew tolerance, and a validity that outlives the phone.
        val notBefore = Date(now - 86_400_000L)
        val notAfter = Date(now + 10L * 365 * 86_400_000L)
        val serial = BigInteger(64, random).abs().max(BigInteger.ONE)
        val subject = X500Name("CN=MyBicocca")

        // Pass a provider instance: Android's built-in "BC" provider can be stripped down.
        val bcProvider = BouncyCastleProvider()
        val signer = JcaContentSignerBuilder("SHA256withRSA")
            .setProvider(bcProvider)
            .build(keyPair.private)

        val certHolder = JcaX509v3CertificateBuilder(
            subject,
            serial,
            notBefore,
            notAfter,
            subject,
            keyPair.public,
        ).build(signer)

        val certificate = JcaX509CertificateConverter()
            .setProvider(bcProvider)
            .getCertificate(certHolder)

        return AdbKeyMaterial(keyPair.private, certificate)
    }
}
