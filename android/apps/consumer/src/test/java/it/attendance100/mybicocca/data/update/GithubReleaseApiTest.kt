package it.attendance100.mybicocca.data.update

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.testing.Answer
import it.attendance100.mybicocca.testing.FakeService
import it.attendance100.mybicocca.testing.NoNetwork
import kotlinx.coroutines.runBlocking
import org.junit.Before
import org.junit.Test

class GithubReleaseApiTest {

    @Before
    fun setUp() = NoNetwork.install()

    /** An app that still asks for the repository under the name of its former owner goes on finding releases. */
    @Test
    fun `releases are found after the repository has moved`() {
        lateinit var service: FakeService
        service = FakeService {
            when (it.path) {
                "/repos/former/app/releases/latest" -> movedTo("http://127.0.0.1:${service.port}/repositories/7/releases/latest")
                "/repos/former/app/releases?per_page=30" -> movedTo("http://127.0.0.1:${service.port}/repositories/7/releases?per_page=30")
                "/repositories/7/releases/latest" -> Answer(body = """{"tag_name": "v1.0"}""")
                "/repositories/7/releases?per_page=30" -> Answer(body = """[{"tag_name": "v1.1"}, {"tag_name": "v1.0"}]""")
                else -> Answer(404)
            }
        }
        service.use {
            val api = GithubReleaseApi("former", "app", "http://127.0.0.1:${service.port}")
            runBlocking {
                assertThat(api.getLatestRelease()?.tagName).isEqualTo("v1.0")
                assertThat(api.getReleases().map { it.tagName }).containsExactly("v1.1", "v1.0").inOrder()
            }
        }
        // GitHub refuses a request without a User-Agent, also the one after the redirect.
        assertThat(service.asked).hasSize(4)
        assertThat(service.asked.map { it.headers["user-agent"] }.distinct()).containsExactly("MyBicocca-Android")
    }

    private fun movedTo(address: String) = Answer(301, """{"message": "Moved Permanently"}""", headers = mapOf("Location" to address))
}
