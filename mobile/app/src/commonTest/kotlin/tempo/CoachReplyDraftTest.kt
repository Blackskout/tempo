package tempo

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.serialization.json.Json

class CoachReplyDraftTest {
    private val origin = "https://tempo.example"
    private val day = "2026-12-20"
    private val report = Record(id = 9, name = "Клиент", rev = 4, sent = 2200)

    @Test
    fun keysSeparateOriginsCoachesClientsAndDates() {
        val file = coachReplyDraftFile(origin, 7, 9, day)
        assertNotEquals(file, coachReplyDraftFile("https://other.example", 7, 9, day))
        assertNotEquals(file, coachReplyDraftFile(origin, 8, 9, day))
        assertNotEquals(file, coachReplyDraftFile(origin, 7, 10, day))
        assertNotEquals(file, coachReplyDraftFile(origin, 7, 9, "2026-12-21"))
        assertNotEquals(file, reportDraftFile(origin, 7, day))
        assertNotEquals(file, programDraftFile(origin, 7, 9))
    }

    @Test
    fun textAndReviewedVersionSurviveSerialization() {
        val draft = CoachReplyDraft()
        val reply = "  Хорошая работа!\nДобавь перекус.  "
        draft.edit(reply, report)
        val serialized = Json.encodeToString(assertNotNull(draft.snapshot))
        val restored = CoachReplyDraft(Json.decodeFromString(serialized))

        assertEquals(reply, restored.text(report))
        assertEquals(draft.snapshot, restored.submission(report))
    }

    @Test
    fun changedReportOrReplyNeedsReviewWithoutLosingText() {
        val draft = CoachReplyDraft()
        val reply = "Ответ тренера"
        draft.edit(reply, report)
        val changes = listOf(
            report.copy(sent = report.sent + 1),
            report.copy(rev = report.rev + 1),
            report.copy(reply = "Ответ с другого устройства"),
        )
        changes.forEach { changed ->
            assertTrue(draft.conflictsWith(changed))
            assertNull(draft.submission(changed))
            assertEquals(reply, draft.text(changed))
        }

        val corrected = report.copy(sent = report.sent + 1, rev = report.rev + 1)
        draft.edit("Уточнённый ответ тренера", corrected)
        assertTrue(draft.conflictsWith(corrected))
        draft.reviewed(corrected)

        assertEquals("Уточнённый ответ тренера", draft.text(corrected))
        assertFalse(draft.conflictsWith(corrected))
        assertNotNull(draft.submission(corrected))
    }

    @Test
    fun unchangedOrBlankReplyCannotBeSubmitted() {
        val saved = report.copy(reply = "Сохранённый ответ")
        val draft = CoachReplyDraft()
        assertEquals(saved.reply, draft.text(saved))
        draft.edit(saved.reply, saved)
        assertNull(draft.snapshot)
        draft.edit("  ${saved.reply} ", saved)
        assertNull(draft.submission(saved))
        draft.edit("  \n", saved)
        assertNull(draft.submission(saved))
    }

    @Test
    fun clearsOnlyAfterMatchingServerConfirmation() {
        val draft = CoachReplyDraft()
        draft.edit("  Ответ тренера  ", report)
        val submitted = assertNotNull(draft.submission(report))
        val saved = report.copy(rev = report.rev + 1, reply = "Ответ тренера")

        assertFalse(draft.confirmSaved(submitted, report))
        assertFalse(draft.confirmSaved(submitted, saved.copy(rev = report.rev)))
        assertFalse(draft.confirmSaved(submitted, saved.copy(sent = report.sent + 1)))
        assertFalse(draft.confirmSaved(submitted, saved.copy(id = report.id + 1)))
        assertFalse(draft.confirmSaved(submitted, saved.copy(reply = "Другой ответ")))
        assertEquals(submitted, draft.snapshot)
        assertEquals(submitted.text, draft.text(saved))

        assertTrue(draft.confirmSaved(submitted, saved))
        assertNull(draft.snapshot)
        assertEquals(saved.reply, draft.text(saved))
    }

    @Test
    fun confirmationDoesNotEraseTextWrittenAfterSubmission() {
        val draft = CoachReplyDraft()
        draft.edit("Первый ответ", report)
        val submitted = assertNotNull(draft.submission(report))
        draft.edit("Новый ответ", report)
        val saved = report.copy(rev = report.rev + 1, reply = "Первый ответ")

        assertFalse(draft.confirmSaved(submitted, saved))
        assertEquals("Новый ответ", draft.text(saved))
        assertTrue(draft.conflictsWith(saved))
    }
}
