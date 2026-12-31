package tempo

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.serialization.Serializable

@Serializable
internal data class ReportInput(val fields: List<String>, val note: String, val photos: List<String>) {
    init {
        require(fields.size == 4 && photos.size <= MAX_REPORT_PHOTOS)
    }
}

internal const val MAX_REPORT_PHOTOS = 4

internal data class PhotoImport(val requestId: Int, val jpegs: List<String>, val failures: Int = 0)

@Serializable
internal data class ReportDraftSnapshot(val input: ReportInput, val baseline: ReportInput, val revision: Int)

internal class ReportDraft(row: Record, stored: ReportDraftSnapshot? = null) : LocalDraft<ReportDraftSnapshot> {
    private var baseline by mutableStateOf(stored?.baseline ?: row.reportInput())
    private var revision by mutableStateOf(stored?.revision ?: row.rev)
    private var input by mutableStateOf(stored?.input ?: baseline)
    override var storedSnapshot by mutableStateOf(stored)
    override var storageError by mutableStateOf(false)
    var awaitingRefresh by mutableStateOf(false)
        private set
    var error by mutableStateOf<String?>(null)
    var editing by mutableStateOf(row.sent == 0L)
        private set
    private var sent by mutableStateOf(row.sent > 0)
    var conflict by mutableStateOf<Record?>(null)
        private set
    var sentNotice by mutableStateOf(false)
        private set

    var fields: List<String>
        get() = input.fields
        set(value) { input = input.copy(fields = value) }
    var note: String
        get() = input.note
        set(value) { input = input.copy(note = value) }
    var photos: List<String>
        get() = input.photos
        set(value) { input = input.copy(photos = value) }

    override val snapshot: ReportDraftSnapshot?
        get() = if (!awaitingRefresh && input != baseline) ReportDraftSnapshot(input, baseline, revision) else null

    val photoSlots: Int get() = MAX_REPORT_PHOTOS - photos.size

    val values: List<Double?> get() = fields.map { it.trim().replace(',', '.').toDoubleOrNull() }
    val validValues: Boolean get() = values.withIndex().all { (i, n) ->
        n?.let { it in 0.0..99999.0 } ?: (photos.isNotEmpty() && fields[i].isBlank())
    }

    val changed: Boolean get() = note.trim() != baseline.note.trim() || photos != baseline.photos ||
        values != baseline.fields.map { it.toDoubleOrNull() }
    val hasUnavailablePhotos: Boolean get() = photos.any { it.startsWith("/image/") && it !in baseline.photos }
    val canSend: Boolean get() = editing && changed && !awaitingRefresh && conflict == null && !hasUnavailablePhotos

    fun edit() {
        editing = true
        sentNotice = false
        error = null
    }

    fun importPhotos(result: PhotoImport) {
        if (result.jpegs.isEmpty() && result.failures == 0) return
        photos = photos + result.jpegs.take(photoSlots)
        error = if (result.failures > 0) "Не удалось прочитать некоторые снимки." else null
    }

    fun removePhoto(index: Int) {
        photos = photos.filterIndexed { i, _ -> i != index }
        error = null
    }

    fun movePhotoEarlier(index: Int) {
        if (index !in 1..photos.lastIndex) return
        photos = photos.toMutableList().apply {
            add(index - 1, removeAt(index))
        }
    }

    fun showConflict(row: Record) {
        conflict = row
    }

    fun refresh(row: Record) {
        if (snapshot == null) accept(row)
        else if (conflict != null) showConflict(row)
    }

    fun keepEditsAfterReview() {
        val latest = conflict ?: return
        baseline = latest.reportInput()
        revision = latest.rev
        conflict = null
        error = null
    }

    fun useServerReport() {
        conflict?.let { accept(it) }
        editing = !sent
        error = null
    }

    fun revisionFor(row: Record): Int = if (row.reportInput() == baseline) row.rev else revision

    suspend fun submit(
        change: Save,
        save: suspend (Save) -> Int,
        load: suspend (String) -> State,
        readPhoto: suspend (String) -> ByteArray,
    ): State? {
        val recovered = try {
            save(change)
            null
        } catch (e: ApiFailure) {
            if (e.status != 409) throw e
            val latest = load(change.day)
            val row = latest.rows.firstOrNull { it.id == change.id } ?: throw e
            if (!matchesSubmittedReport(change, row, readPhoto)) {
                showConflict(row)
                return latest
            }
            latest
        }
        confirmSent()
        return recovered
    }

    fun confirmSent() {
        awaitingRefresh = true
        editing = false
        sentNotice = true
    }

    fun accept(row: Record) {
        if (!sent || awaitingRefresh) editing = row.sent == 0L
        sent = row.sent > 0
        baseline = row.reportInput()
        revision = row.rev
        input = baseline
        awaitingRefresh = false
        conflict = null
    }
}

private fun Record.reportInput(): ReportInput = ReportInput(
    List(4) { values?.getOrNull(it)?.toString()?.removeSuffix(".0") ?: "" }, note, images,
)
