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
    var editing by mutableStateOf(row.sent == 0L || stored != null)
        private set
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
    val canSend: Boolean get() = editing && changed && !awaitingRefresh && conflict == null &&
        photos.none { it.startsWith("/image/") && it !in baseline.photos }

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

    fun showConflict(row: Record) {
        conflict = row
    }

    fun keepEditsAfterReview() {
        val latest = conflict ?: return
        baseline = latest.reportInput()
        revision = latest.rev
        conflict = null
        error = if (photos.any { it.startsWith("/image/") && it !in latest.images }) {
            "Убери снимки, которых больше нет в отчёте на сервере."
        } else null
    }

    fun useServerReport() {
        conflict?.let { accept(it) }
        editing = false
        error = null
    }

    fun revisionFor(row: Record): Int = if (row.reportInput() == baseline) row.rev else revision

    fun confirmSent() {
        awaitingRefresh = true
        editing = false
        sentNotice = true
    }

    fun accept(row: Record) {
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
