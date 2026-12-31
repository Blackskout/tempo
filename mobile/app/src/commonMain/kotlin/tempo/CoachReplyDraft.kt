package tempo

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.serialization.Serializable

internal fun coachReplyDraftFile(origin: String, coach: Long, client: Long, day: String): String =
    "coach-reply-$client-${reportDraftFile(origin, coach, day)}"

@Serializable
internal data class CoachReplyDraftSnapshot(
    val text: String,
    val client: Long,
    val savedReply: String,
    val reportSent: Long,
    val reportRevision: Int,
) {
    fun matchesSavedReply(row: Record): Boolean =
        row.id == client && row.sent == reportSent && row.rev > reportRevision &&
            row.reply.isNotBlank() && row.reply != savedReply && row.reply == text.trim()
}

internal class CoachReplyDraft(stored: CoachReplyDraftSnapshot? = null) : LocalDraft<CoachReplyDraftSnapshot> {
    override var snapshot by mutableStateOf(stored)
        private set
    override var storedSnapshot by mutableStateOf(stored)
    override var storageError by mutableStateOf(false)

    fun text(row: Record): String = snapshot?.text ?: row.reply

    fun edit(text: String, row: Record) {
        snapshot = if (text == row.reply && !conflictsWith(row)) null
        else snapshot?.copy(text = text) ?: CoachReplyDraftSnapshot(text, row.id, row.reply, row.sent, row.rev)
    }

    fun conflictsWith(row: Record): Boolean = snapshot?.let {
        it.client != row.id || it.savedReply != row.reply || it.reportSent != row.sent || it.reportRevision != row.rev
    } == true

    fun reviewed(row: Record) {
        val draft = snapshot ?: return
        if (row.id != draft.client) return
        snapshot = draft.copy(savedReply = row.reply, reportSent = row.sent, reportRevision = row.rev)
    }

    fun submission(row: Record): CoachReplyDraftSnapshot? {
        val draft = snapshot ?: return null
        val reply = draft.text.trim()
        return draft.takeIf { row.sent > 0 && !conflictsWith(row) && reply.isNotEmpty() && reply != row.reply }
    }

    fun confirmSaved(submitted: CoachReplyDraftSnapshot, saved: Record): Boolean {
        if (snapshot != submitted || !submitted.matchesSavedReply(saved)) return false
        snapshot = null
        return true
    }
}
