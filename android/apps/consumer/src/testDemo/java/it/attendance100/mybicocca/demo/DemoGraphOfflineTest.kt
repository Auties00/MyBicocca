package it.attendance100.mybicocca.demo

import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import it.attendance100.mybicocca.data.repository.MapRepositoryImpl
import it.attendance100.mybicocca.data.repository.UpdateRepositoryImpl
import it.attendance100.mybicocca.di.RepositoryModule
import org.junit.Test
import java.io.DataInputStream
import java.lang.reflect.Modifier

/**
 * That nothing the demo gives the app for its data can reach a server, whatever it is asked: from each
 * class in the demo's [RepositoryModule] through the app's own classes it uses, none names something
 * that opens a connection. A repository that still needs one gets a demo of its own. [HARMLESS] are
 * the only exceptions.
 */
class DemoGraphOfflineTest {

    private val given = RepositoryModule::class.java.declaredMethods.filter { Modifier.isAbstract(it.modifiers) }

    @Test
    fun `no repository of the demo can reach a server`() {
        assertThat(given.size).isGreaterThan(40)
        // What the app gets here is one of the classes the walk starts from anyway.
        val interfaces = given.map { it.returnType.name.path() }.toSet()
        val waysOut = given.mapNotNull { wayOut(it.parameterTypes.single(), interfaces + HARMLESS) }
        assertWithMessage("the demo reaches a server through").that(waysOut).isEmpty()
    }

    @Test
    fun `those of the real app are found`() {
        assertThat(wayOut(MapRepositoryImpl::class.java)).isNotNull()
        assertThat(wayOut(UpdateRepositoryImpl::class.java)).isNotNull()
    }

    /** The classes from [start] to the first that opens a connection, or null. */
    private fun wayOut(start: Class<*>, ends: Set<String> = emptySet()): String? {
        val from = mutableMapOf<String, String?>(start.name.path() to null)
        val open = ArrayDeque(from.keys)
        while (open.isNotEmpty()) {
            val name = open.removeFirst()
            for (used in namedBy(name)) {
                if (OPENS_CONNECTIONS.any { used.startsWith(it) }) {
                    return generateSequence(name) { from[it] }.toList().reversed().plus(used).joinToString(" -> ") { it.substringAfterLast('/') }
                }
                if (used.startsWith(APP) && used !in ends && used !in from) {
                    from[used] = name
                    open += used
                }
            }
        }
        return null
    }

    /** The classes named by the compiled class [name], which are all it can create or call. */
    private fun namedBy(name: String): Set<String> {
        val file = javaClass.classLoader!!.getResourceAsStream("$name.class") ?: return emptySet()
        return DataInputStream(file.buffered()).use { data ->
            data.skipBytes(8)
            val texts = mutableMapOf<Int, String>()
            val classes = mutableListOf<Int>()
            val count = data.readUnsignedShort()
            var i = 1
            while (i < count) {
                when (val kind = data.readUnsignedByte()) {
                    1 -> texts[i] = data.readUTF()
                    7 -> classes += data.readUnsignedShort()
                    8, 16, 19, 20 -> data.readUnsignedShort()
                    15 -> { data.readUnsignedByte(); data.readUnsignedShort() }
                    3, 4, 9, 10, 11, 12, 17, 18 -> data.readInt()
                    5, 6 -> { data.readLong(); i++ }
                    else -> error("$name: unknown constant $kind")
                }
                i++
            }
            classes.map { texts.getValue(it).trimStart('[').removePrefix("L").removeSuffix(";") }.toSet()
        }
    }

    private fun String.path() = replace('.', '/')

    private companion object {
        const val APP = "it/attendance100/mybicocca/"

        val HARMLESS = setOf(
            // Both ask on behalf of the accounts saved on this phone. The demo saves none, but can take over
            // those of a debug build it's installed over; then only the missing permission stops them.
            "it/attendance100/mybicocca/data/auth/SessionManager",
            "it/attendance100/mybicocca/data/notification/UniversityNotificationRefreshWorker",
            // Reads the course catalogue that ships with the app; its neighbour has the client.
            "it/attendance100/mybicocca/data/remote/elearning/api/MoodleWebResources",
        )

        val OPENS_CONNECTIONS = listOf(
            "okhttp3/", "io/ktor/client/", "java/net/URLConnection", "java/net/HttpURLConnection", "java/net/Socket",
            "java/net/DatagramSocket", "javax/net/", "android/webkit/WebView", "com/google/firebase/",
        )
    }
}
