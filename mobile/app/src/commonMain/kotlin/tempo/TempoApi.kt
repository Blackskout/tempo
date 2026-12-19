package tempo

import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.request.HttpRequestBuilder
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.parameter
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.contentType
import io.ktor.http.setCookie
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

internal const val pilotOrigin = "http://127.0.0.1:18457"

@Serializable
internal data class Profile(val id: Long, val name: String, val coach: Long?)

@Serializable
internal data class Record(
    val id: Long,
    val name: String,
    val rev: Int,
    val ex: List<String> = emptyList(),
    val done: List<Int> = emptyList(),
    val values: List<Double?>? = null,
    val images: List<String> = emptyList(),
    val note: String = "",
    val reply: String = "",
    val sent: Long = 0,
)

@Serializable
internal data class Pending(val id: Long, val name: String, val day: String)

@Serializable
internal data class State(
    val u: Profile,
    val rows: List<Record>,
    val d: String,
    val today: String,
    val queue: List<Pending> = emptyList(),
)

@Serializable
internal data class Lesson(
    val date: String,
    val title: String = "",
    val ex: List<String> = emptyList(),
    val rest: Boolean = false,
    val required: Boolean = false,
)

@Serializable
internal data class Program(val sessions: List<Lesson>, val stamp: String)

@Serializable
internal data class Invite(val url: String, val expiresAt: Long)

@Serializable
private data class Credentials(
    val login: String,
    val password: String,
    val name: String = "",
    val code: String = "",
)

@Serializable
private data class Invitation(val sessions: List<Lesson>)

@Serializable
private data class ProgramUpdate(val sessions: List<Lesson>, val stamp: String, val confirm: Boolean)

@Serializable
internal data class Save(
    val action: String,
    val id: Long,
    val day: String,
    val rev: Int,
    val values: List<Double?> = emptyList(),
    val note: String = "",
    val images: List<String> = emptyList(),
    val reply: String = "",
    val i: Int = 0,
)

@Serializable
private data class Failure(val error: String)

internal class ApiFailure(val status: Int, message: String) : Exception(message)

internal class TempoApi(initialToken: String? = null) {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private var token = initialToken?.takeIf(sessionTokenPattern::matches)
    private val client = HttpClient {
        followRedirects = false
        install(HttpTimeout) { requestTimeoutMillis = 15_000 }
    }

    suspend fun authenticate(login: String, password: String, name: String, code: String): String {
        val response = requestPost("/auth", Credentials(login, password, name, code))
        check(response)
        val issuedToken = response.setCookie().singleOrNull { it.name == sessionCookie }?.value
            ?.takeIf(sessionTokenPattern::matches)
            ?: throw ApiFailure(response.status.value, "Сервер не выдал сессию. Попробуй войти снова.")
        token = issuedToken
        return issuedToken
    }

    suspend fun state(day: String? = null): State = json.decodeFromString(check(client.get("$pilotOrigin/state") {
        attachSession()
        day?.let { parameter("day", it) }
    }))

    suspend fun program(id: Long): Program =
        json.decodeFromString(check(client.get("$pilotOrigin/program/$id") { attachSession() }))

    suspend fun photo(path: String): ByteArray {
        require(Regex("/image/[0-9]+/[0-9-]+/[a-f0-9]+").matches(path))
        val response = client.get(pilotOrigin + path) { attachSession() }
        if (response.status.value != 200) check(response)
        return response.body()
    }

    suspend fun updateProgram(id: Long, lessons: List<Lesson>, stamp: String, confirm: Boolean) {
        post("/program/$id", ProgramUpdate(lessons, stamp, confirm))
    }

    suspend fun invite(lessons: List<Lesson>): Invite =
        json.decodeFromString(post("/invite", Invitation(lessons)))

    suspend fun save(change: Save) { post("/save", change) }

    suspend fun logout() { post("/logout", emptyMap<String, String>()) }

    fun close() { client.close() }

    private suspend inline fun <reified T> post(path: String, body: T): String =
        check(requestPost(path, body))

    private suspend inline fun <reified T> requestPost(path: String, body: T): HttpResponse =
        client.post("$pilotOrigin$path") {
            attachSession()
            contentType(ContentType.Application.Json)
            header("Origin", pilotOrigin)
            setBody(json.encodeToString(body))
        }

    private fun HttpRequestBuilder.attachSession() {
        token?.let { header(HttpHeaders.Cookie, "$sessionCookie=$it") }
    }

    private suspend fun check(response: HttpResponse): String {
        val body = response.bodyAsText()
        if (response.status.value in 200..299) return body
        val message = runCatching { json.decodeFromString<Failure>(body).error }.getOrNull()
        throw ApiFailure(response.status.value, message ?: when (response.status.value) {
            401 -> "Сессия истекла. Войди снова."
            403 -> "Нет доступа к этому действию."
            else -> "Сервер вернул ошибку ${response.status.value}."
        })
    }
}

private const val sessionCookie = "tempo"
internal val sessionTokenPattern = Regex("[a-f0-9]{64}")
private val invitePattern = Regex("[a-f0-9]{64}")

internal fun inviteCode(input: String): String? {
    val value = input.trim()
    val code = when {
        value.startsWith("tempo://invite/") -> value.removePrefix("tempo://invite/")
        value.startsWith("$pilotOrigin/#") -> value.removePrefix("$pilotOrigin/#")
        else -> value
    }
    return code.takeIf(invitePattern::matches)
}
