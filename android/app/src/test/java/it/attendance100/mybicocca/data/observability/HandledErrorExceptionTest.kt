package it.attendance100.mybicocca.data.observability

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.core.observability.ErrorInfo
import it.attendance100.mybicocca.core.observability.Outcome
import it.attendance100.mybicocca.core.observability.Service
import org.junit.Test

/**
 * Coverage for the non-fatal [AppTelemetrySink] records: it says only the kind, service and
 * place, never the original message or cause, and its stack is the root cause's frames under a
 * synthetic frame per place and kind, which is what Crashlytics groups on.
 */
class HandledErrorExceptionTest {

    private val info = ErrorInfo(Outcome.DECODE, Service.ESSE3)

    @Test
    fun `the message holds only the kind, service and place`() {
        val error = HandledErrorException(info, "exams", IllegalStateException("Mario Rossi 123456"))

        assertThat(error.message).isEqualTo("decode esse3 at exams")
        assertThat(error.cause).isNull()
    }

    @Test
    fun `the stack is a synthetic frame over the root cause's frames`() {
        val root = IllegalArgumentException("secret").apply {
            stackTrace = arrayOf(
                StackTraceElement("com.example.Parser", "parse", "Parser.kt", 12),
                StackTraceElement("com.example.Repo", "load", "Repo.kt", 34),
            )
        }
        val wrapper = RuntimeException("wrapper", root).apply {
            stackTrace = arrayOf(StackTraceElement("com.example.Wrapper", "wrap", "Wrapper.kt", 1))
        }

        val error = HandledErrorException(info, "exams", wrapper)

        assertThat(error.stackTrace.toList()).containsExactly(
            StackTraceElement("HandledError", "exams_decode", null, -1),
            StackTraceElement("com.example.Parser", "parse", "Parser.kt", 12),
            StackTraceElement("com.example.Repo", "load", "Repo.kt", 34),
        ).inOrder()
    }

    @Test
    fun `a cyclic cause chain still yields a stack`() {
        val a = IllegalStateException("a")
        val b = IllegalArgumentException("b", a)
        a.initCause(b)

        val error = HandledErrorException(info, "exams", a)

        assertThat(error.stackTrace.first())
            .isEqualTo(StackTraceElement("HandledError", "exams_decode", null, -1))
    }
}
