package tempo

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlinx.serialization.json.Json

class ReportDraftTest {
    private val row = Record(id = 7, name = "Клиент", rev = 12)

    @Test
    fun restoresPartialNumbersCommentAndPendingPhotos() {
        val draft = ReportDraft(row)
        draft.fields = listOf("1800", "25,", "", "")
        draft.note = "Комментарий\nко второму снимку"
        draft.photos = listOf("data:image/jpeg;base64,first", "data:image/jpeg;base64,second")
        val disk = Json.encodeToString(requireNotNull(draft.snapshot))

        val restored = ReportDraft(row, Json.decodeFromString(disk))
        assertEquals(listOf("1800", "25,", "", ""), restored.fields)
        assertEquals("Комментарий\nко второму снимку", restored.note)
        assertEquals(listOf("data:image/jpeg;base64,first", "data:image/jpeg;base64,second"), restored.photos)
    }

    @Test
    fun usesStoredRevisionForChangedServerReportButAllowsExerciseUpdates() {
        val draft = ReportDraft(row).apply { note = "Локальная правка" }
        val restored = ReportDraft(row, draft.snapshot)
        assertEquals(13, restored.revisionFor(row.copy(rev = 13, done = listOf(0))))
        assertEquals(12, restored.revisionFor(row.copy(rev = 13, note = "Другая правка", sent = 100)))
    }

    @Test
    fun acknowledgedReportNoLongerHasPendingEditsEvenBeforeRefresh() {
        val draft = ReportDraft(row).apply { note = "Готово" }
        draft.confirmSent()
        assertNull(draft.snapshot)
        assertEquals("Готово", draft.note)
        draft.accept(row.copy(rev = 13, note = "Готово", sent = 100))
        draft.note = "Исправление"
        assertEquals(13, draft.revisionFor(row.copy(rev = 14, note = "Другая правка", sent = 200)))
    }

    @Test
    fun filenamesKeepAccountsDatesAndServersSeparate() {
        val key = reportDraftFile("https://pilot.example/", 7, "2026-12-20")
        assertNotEquals(key, reportDraftFile("https://pilot.example/", 8, "2026-12-20"))
        assertNotEquals(key, reportDraftFile("https://pilot.example/", 7, "2026-12-21"))
        assertNotEquals(key, reportDraftFile("https://second.example/", 7, "2026-12-20"))
    }
}
