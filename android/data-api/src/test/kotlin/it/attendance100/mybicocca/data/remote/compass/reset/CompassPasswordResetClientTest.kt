package it.attendance100.mybicocca.data.remote.compass.reset

import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.request.forms.FormDataContent
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue

class CompassPasswordResetClientTest {

    private fun fixture(name: String): String =
        checkNotNull(javaClass.getResource("/compass/reset/$name")) { "missing fixture $name" }.readText()

    @Test
    fun `parses the recorded password reset page form and fields`() {
        val form = CompassPasswordResetParser.parseResetPage(fixture("password_reset_page.html"))
        assertEquals("https://unibicocca.compasscloud.it/api/auth/v1/common/resetPassword", form.action)
        assertEquals(setOf("username_dimenticato", "username", "email"), form.fields)
    }

    @Test
    fun `rejects a page without the reset form`() {
        assertThrows<CompassPasswordResetUnavailable> {
            CompassPasswordResetParser.parseResetPage("<html><body><p>Maintenance</p></body></html>")
        }
    }

    @Test
    fun `parses recorded success reply`() {
        val reply = assertIs<CompassPasswordResetReply.Sent>(
            CompassPasswordResetParser.parseReply(200, fixture("reset_success.json")),
        )
        assertTrue(reply.message.orEmpty().contains("recupero password", ignoreCase = true))
    }

    @Test
    fun `parses recorded invalid email and empty email errors`() {
        val invalid = assertIs<CompassPasswordResetReply.InvalidEmail>(
            CompassPasswordResetParser.parseReply(400, fixture("reset_invalid_email.json")),
        )
        assertEquals("La mail inserita non è valida.", invalid.message)

        val empty = assertIs<CompassPasswordResetReply.InvalidEmail>(
            CompassPasswordResetParser.parseReply(400, fixture("reset_empty_email.json")),
        )
        assertTrue(empty.message.contains("indirizzo email", ignoreCase = true))
    }

    @Test
    fun `parses recorded disabled error when app session is missing`() {
        val disabled = assertIs<CompassPasswordResetReply.Disabled>(
            CompassPasswordResetParser.parseReply(400, fixture("reset_disabled.json")),
        )
        assertEquals("Recupero password non abilitato.", disabled.message)
    }

    @Test
    fun `classifies unknown account, captcha, generic server errors, and html notices`() {
        assertIs<CompassPasswordResetReply.UnknownAccount>(
            CompassPasswordResetParser.parseReply(400, """{"status":"error","messaggio":"Account non trovato."}"""),
        )
        assertIs<CompassPasswordResetReply.CaptchaInvalid>(
            CompassPasswordResetParser.parseReply(400, """{"status":"error","messaggio":"Captcha non valido."}"""),
        )
        val server = assertIs<CompassPasswordResetReply.ServerError>(
            CompassPasswordResetParser.parseReply(429, """{"status":"error","messaggio":"Troppe richieste, riprova più tardi."}"""),
        )
        assertEquals("Troppe richieste, riprova più tardi.", server.message)

        val htmlErr = assertIs<CompassPasswordResetReply.ServerError>(
            CompassPasswordResetParser.parseReply(
                200,
                """<div class="bs-callout avvisi">Servizio temporaneamente non disponibile.</div>""",
            ),
        )
        assertEquals("Servizio temporaneamente non disponibile.", htmlErr.message)
    }

    @Test
    fun `throws unavailable on unparseable non-json reply`() {
        assertThrows<CompassPasswordResetUnavailable> {
            CompassPasswordResetParser.parseReply(502, "<html><body>Bad Gateway</body></html>")
        }
    }

    @Test
    fun `client opens app session via getToken before posting reset request`() = runTest {
        val seenPaths = mutableListOf<String>()
        var postedParams: Map<String, String> = emptyMap()
        val engine = MockEngine { request ->
            seenPaths += "${request.method.value} ${request.url.encodedPath}"
            when (request.url.encodedPath) {
                "/api/apps/v1/mylunch/auth/getToken" -> respond(
                    content = "<html></html>",
                    status = HttpStatusCode.OK,
                    headers = headersOf(
                        HttpHeaders.SetCookie to listOf("compasscloud_it_ci_session=abc123; Path=/"),
                    ),
                )
                "/api/auth/v1/common/resetPassword" -> {
                    assertEquals(HttpMethod.Post, request.method)
                    val parsed = (request.body as FormDataContent).formData
                    postedParams = parsed.names().associateWith { parsed[it].orEmpty() }
                    respond(
                        content = fixture("reset_success.json"),
                        status = HttpStatusCode.OK,
                        headers = headersOf(HttpHeaders.ContentType, ContentType.Application.Json.toString()),
                    )
                }
                else -> error("Unexpected request: ${request.url}")
            }
        }

        CompassPasswordResetClient(engine = engine).use { client ->
            val reply = client.requestPasswordReset("  student@campus.unimib.it  ")
            assertIs<CompassPasswordResetReply.Sent>(reply)
        }

        assertEquals(
            listOf(
                "GET /api/apps/v1/mylunch/auth/getToken",
                "POST /api/auth/v1/common/resetPassword",
            ),
            seenPaths,
        )
        assertEquals("1", postedParams["username_dimenticato"])
        assertEquals("", postedParams["username"])
        assertEquals("student@campus.unimib.it", postedParams["email"])
    }
}
