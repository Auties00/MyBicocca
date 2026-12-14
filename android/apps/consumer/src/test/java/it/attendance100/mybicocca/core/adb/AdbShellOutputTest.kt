package it.attendance100.mybicocca.core.adb

import com.google.common.truth.Truth.assertThat
import org.junit.Test
import java.io.IOException
import java.io.InputStream

class AdbShellOutputTest {

    @Test
    fun `a stream that throws once the shell has exited still yields what it sent`() {
        val sent = "$ exit\n".byteInputStream()
        val closing = object : InputStream() {
            override fun read(): Int = sent.read().takeIf { it >= 0 } ?: throw IOException("Stream closed.")
        }

        assertThat(closing.readUntilClosed()).isEqualTo("$ exit\n")
    }
}
