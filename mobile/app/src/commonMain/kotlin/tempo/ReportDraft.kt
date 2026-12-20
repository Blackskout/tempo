package tempo

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.serialization.Serializable

@Serializable
internal data class ReportInput(val fields: List<String>, val note: String, val photos: List<String>) {
    init {
        require(fields.size == 4 && photos.size <= 4)
    }
}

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

    fun revisionFor(row: Record): Int = if (row.reportInput() == baseline) row.rev else revision

    fun confirmSent() {
        awaitingRefresh = true
    }

    fun accept(row: Record) {
        baseline = row.reportInput()
        revision = row.rev
        input = baseline
        awaitingRefresh = false
    }
}

private fun Record.reportInput(): ReportInput = ReportInput(
    List(4) { values?.getOrNull(it)?.toString()?.removeSuffix(".0") ?: "" }, note, images,
)
