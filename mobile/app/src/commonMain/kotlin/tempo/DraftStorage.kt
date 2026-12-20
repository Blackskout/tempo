package tempo

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import kotlin.io.encoding.Base64
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.IO
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import kotlinx.serialization.json.Json

private val draftDay = Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}")

private fun accountPrefix(origin: String, account: Long): String =
    "${Base64.UrlSafe.encode(origin.encodeToByteArray()).trimEnd('=')}-$account-"

internal fun reportDraftFile(origin: String, account: Long, day: String): String {
    require(draftDay.matches(day))
    return "${accountPrefix(origin, account)}$day.json"
}

internal fun pastReportDays(files: List<String>, origin: String, account: Long, since: String, today: String): List<String> {
    val prefix = accountPrefix(origin, account)
    return files.asSequence().filter { it.startsWith(prefix) && it.endsWith(".json") }
        .map { it.removePrefix(prefix).removeSuffix(".json") }
        .filter { draftDay.matches(it) && it >= since && it < today }
        .distinct().sortedDescending().toList()
}

internal fun programDraftFile(origin: String, coach: Long, client: Long?): String =
    "${accountPrefix(origin, coach)}program-${client ?: "invite"}.json"

internal interface LocalDraft<T> {
    val snapshot: T?
    var storedSnapshot: T?
    var storageError: Boolean
}

internal class DraftStorage(
    private val readFile: (String) -> String?,
    private val writeFile: (String, String?) -> Boolean,
    private val listFiles: () -> String?,
) {
    private val mutex = Mutex()

    companion object {
        fun inMemory(): DraftStorage {
            val files = mutableMapOf<String, String>()
            return DraftStorage(files::get, { name, contents ->
                if (contents == null) files.remove(name) else files[name] = contents
                true
            }, { files.keys.joinToString("\n") })
        }
    }

    suspend fun pastReports(origin: String, account: Long, since: String, today: String): List<String> = mutex.withLock {
        withContext(Dispatchers.IO) {
            pastReportDays(checkNotNull(listFiles()).lines(), origin, account, since, today)
        }
    }

    suspend fun <T> load(file: String, codec: KSerializer<T>): T? = mutex.withLock {
        withContext(Dispatchers.IO) { readFile(file)?.let { Json.decodeFromString(codec, it) } }
    }

    suspend fun <T> save(file: String, codec: KSerializer<T>, draft: LocalDraft<T>) = mutex.withLock {
        val snapshot = draft.snapshot
        if (snapshot == draft.storedSnapshot && !draft.storageError) return@withLock
        draft.storageError = try {
            withContext(Dispatchers.IO) { check(writeFile(file, snapshot?.let { Json.encodeToString(codec, it) })) }
            draft.storedSnapshot = snapshot
            false
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            true
        }
    }
}

internal data class DraftLoad<D>(val draft: D?, val failed: Boolean, val retry: () -> Unit)

@Composable
internal fun <T, D : LocalDraft<T>> rememberDraft(
    file: String?,
    storage: DraftStorage,
    codec: KSerializer<T>,
    create: (T?) -> D,
): DraftLoad<D> {
    var loaded by remember(file) { mutableStateOf<D?>(null) }
    var failed by remember(file) { mutableStateOf(false) }
    var attempts by remember(file) { mutableStateOf(0) }
    LaunchedEffect(file, attempts) {
        if (file == null) return@LaunchedEffect
        val stored = try {
            storage.load(file, codec)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            failed = true
            return@LaunchedEffect
        }
        val draft = create(stored)
        loaded = draft
        snapshotFlow { draft.snapshot }.collect { storage.save(file, codec, draft) }
    }
    return DraftLoad(loaded, failed) { failed = false; attempts++ }
}
