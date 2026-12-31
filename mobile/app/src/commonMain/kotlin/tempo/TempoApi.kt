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
import kotlin.io.encoding.Base64

internal const val pilotOrigin = "http://127.0.0.1:18457"
internal const val showcaseOrigin = "http://127.0.0.1:18458"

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
    val history: List<ReportHistoryEntry> = emptyList(),
    val title: String = "",
) {
    val previousReply: String?
        get() = history.firstNotNullOfOrNull { it.reply?.takeIf(String::isNotBlank) }
}

@Serializable
internal data class ReportHistoryEntry(val reply: String? = null)

@Serializable
internal data class Pending(val id: Long, val name: String, val day: String, val corrected: Boolean = false)

@Serializable
internal data class PastReply(val day: String)

@Serializable
internal data class RecentReport(val day: String, val answered: Boolean)

@Serializable
private data class RecentReports(val reports: List<RecentReport>)

@Serializable
internal data class State(
    val u: Profile,
    val rows: List<Record>,
    val d: String,
    val today: String,
    val queue: List<Pending> = emptyList(),
    val since: String = "2020-01-01",
    val pastReplies: List<PastReply> = emptyList(),
) {
    fun nextReport(answeredId: Long, answeredDay: String): Pending? =
        queue.firstOrNull { it.id != answeredId || it.day != answeredDay }

    fun restoreWithLatestQueue(latest: State): State =
        if (d == latest.d) latest else copy(queue = latest.queue)
}

@Serializable
internal data class Lesson(
    val date: String,
    val title: String = "",
    val ex: List<String> = emptyList(),
    val rest: Boolean = false,
    val required: Boolean = false,
    val done: List<Int> = emptyList(),
)

@Serializable
internal data class Program(val sessions: List<Lesson>, val stamp: String, val last: String? = null) {
    fun matchesSchedule(lessons: List<Lesson>): Boolean =
        sessions.map { it.copy(done = emptyList()) } == lessons.sortedBy { it.date }
}

@Serializable
internal data class Invite(val url: String, val expiresAt: Long)

@Serializable
internal data class EntryMode(val yandexOnly: Boolean = false, val mobile: Boolean = false, val demo: Boolean = false)

internal enum class ShowcaseRole(val value: String) { Coach("coach"), Client("client") }

@Serializable
internal data class InvitePreview(val coach: String)

@Serializable
internal data class BrowserEntry(val key: String, val url: String)

@Serializable
private data class EntryRequest(val mode: String, val code: String, val name: String, val remember: Boolean)

@Serializable
private data class Credentials(
    val login: String,
    val password: String,
    val name: String = "",
    val code: String = "",
)

@Serializable
private data class Invitation(val sessions: List<Lesson>, val mobile: Boolean = true)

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
    val marks: List<ExerciseChange> = emptyList(),
)

@Serializable
internal data class ExerciseChange(val i: Int, val done: Boolean)

@Serializable
internal data class SavedExerciseMarks(val rev: Int, val done: List<Int>)

@Serializable
private data class Failure(val error: String, val code: String? = null)

@Serializable
private data class SavedRecord(val rev: Int)

internal class ApiFailure(val status: Int, message: String, val code: String? = null) : Exception(message)

internal class TempoApi(private val origin: String, initialToken: String? = null) {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val sessionCookie = sessionCookieFor(origin)
    private var token = initialToken?.takeIf(sessionTokenPattern::matches)
    private val client = HttpClient {
        followRedirects = false
        install(HttpTimeout) { requestTimeoutMillis = 15_000 }
    }

    suspend fun authenticate(login: String, password: String, name: String, code: String): String {
        val response = requestPost("/auth", Credentials(login, password, name, code))
        return acceptSession(response)
    }

    suspend fun entryMode(): EntryMode =
        json.decodeFromString(check(client.get("$origin/identity")))

    suspend fun visitShowcase(role: ShowcaseRole): String {
        require(origin == showcaseOrigin)
        return acceptSession(requestPost("/demo/login", mapOf("role" to role.value)))
    }

    suspend fun previewInvite(code: String): InvitePreview =
        json.decodeFromString(post("/entry/preview", mapOf("code" to code)))

    suspend fun startEntry(code: String, name: String, remember: Boolean): BrowserEntry {
        val result = json.decodeFromString<BrowserEntry>(post(
            "/entry/mobile/start", EntryRequest(if (code.isEmpty()) "login" else "join", code, name, remember),
        ))
        if (!sessionTokenPattern.matches(result.key) || !browserLaunchUrl(result.url, origin)) {
            throw ApiFailure(400, "Сервер вернул неверную ссылку для входа.")
        }
        return result
    }

    suspend fun finishEntry(key: String): String? {
        val response = requestPost("/entry/mobile/claim", mapOf("key" to key))
        return if (response.status.value == 202) null else acceptSession(response)
    }

    private suspend fun acceptSession(response: HttpResponse): String {
        check(response)
        val issuedToken = response.setCookie().singleOrNull { it.name == sessionCookie }?.value
            ?.takeIf(sessionTokenPattern::matches)
            ?: throw ApiFailure(response.status.value, "Сервер не выдал сессию. Попробуй войти снова.")
        token = issuedToken
        return issuedToken
    }

    suspend fun state(day: String? = null): State = json.decodeFromString(check(client.get("$origin/state") {
        attachSession()
        day?.let { parameter("day", it) }
    }))

    suspend fun program(id: Long): Program =
        json.decodeFromString(check(client.get("$origin/program/$id") { attachSession() }))

    suspend fun recentReports(id: Long): List<RecentReport> =
        json.decodeFromString<RecentReports>(check(client.get("$origin/clients/$id/reports") {
            attachSession()
        })).reports

    suspend fun photo(path: String): ByteArray {
        require(Regex("/image/[0-9]+/[0-9-]+/[a-f0-9]+").matches(path))
        val response = client.get(origin + path) { attachSession() }
        if (response.status.value != 200) check(response)
        return response.body()
    }

    suspend fun updateProgram(id: Long, lessons: List<Lesson>, stamp: String, confirm: Boolean) {
        post("/program/$id", ProgramUpdate(lessons, stamp, confirm))
    }

    suspend fun invite(lessons: List<Lesson>): Invite =
        json.decodeFromString(post("/invite", Invitation(lessons)))

    suspend fun save(change: Save): Int = json.decodeFromString<SavedRecord>(post("/save", change)).rev

    suspend fun saveExerciseMarks(change: Save): SavedExerciseMarks =
        json.decodeFromString(post("/save", change))

    suspend fun logout() { post("/logout", emptyMap<String, String>()) }

    fun close() { client.close() }

    private suspend inline fun <reified T> post(path: String, body: T): String =
        check(requestPost(path, body))

    private suspend inline fun <reified T> requestPost(path: String, body: T): HttpResponse =
        client.post("$origin$path") {
            attachSession()
            contentType(ContentType.Application.Json)
            header("Origin", origin)
            setBody(json.encodeToString(body))
        }

    private fun HttpRequestBuilder.attachSession() {
        token?.let { header(HttpHeaders.Cookie, "$sessionCookie=$it") }
    }

    private suspend fun check(response: HttpResponse): String {
        val body = response.bodyAsText()
        if (response.status.value in 200..299) return body
        val failure = runCatching { json.decodeFromString<Failure>(body) }.getOrNull()
        val message = failure?.error ?: when (response.status.value) {
            401 -> "Сессия истекла. Войди снова."
            403 -> "Нет доступа к этому действию."
            else -> "Сервер вернул ошибку ${response.status.value}."
        }
        throw ApiFailure(response.status.value, message, failure?.code)
    }
}

internal suspend fun matchesSubmittedReport(
    change: Save,
    row: Record,
    readPhoto: suspend (String) -> ByteArray,
): Boolean {
    if (row.sent <= 0 || row.rev <= change.rev || row.note != change.note.trim() ||
        row.values != change.values || row.images.size != change.images.size
    ) return false
    val jpeg = "data:image/jpeg;base64,"
    return change.images.zip(row.images).all { (local, remote) ->
        local == remote || (
            local.startsWith(jpeg) && Base64.decode(local.removePrefix(jpeg)).contentEquals(readPhoto(remote))
        )
    }
}

internal val sessionTokenPattern = Regex("[a-f0-9]{64}")
private val httpsOrigin = Regex("https://[a-z0-9]+(?:[.-][a-z0-9]+)+")
internal const val entryReturnUrl = "ru.tempo.pilot://entry/return"

internal fun configuredOrigin(value: String?): String =
    value?.takeIf { it == showcaseOrigin || httpsOrigin.matches(it) } ?: pilotOrigin

internal fun sessionCookieFor(origin: String): String = if (origin == showcaseOrigin) "tempo_roles" else "tempo"

internal class IncomingLink(val url: String)

internal fun browserLaunchUrl(value: String, origin: String): Boolean {
    val prefix = "$origin/entry/mobile/open/"
    return value.startsWith(prefix) && sessionTokenPattern.matches(value.removePrefix(prefix))
}

internal fun inviteCode(input: String, origin: String = pilotOrigin): String? {
    val value = input.trim()
    val appLink = "tempo://invite/?origin=$origin#"
    val code = when {
        value.startsWith(appLink) -> value.removePrefix(appLink)
        origin == pilotOrigin && value.startsWith("tempo://invite/") -> value.removePrefix("tempo://invite/")
        value.startsWith("$origin/join#") -> value.removePrefix("$origin/join#")
        value.startsWith("$origin/#") -> value.removePrefix("$origin/#")
        else -> value
    }
    return code.takeIf(sessionTokenPattern::matches)
}
