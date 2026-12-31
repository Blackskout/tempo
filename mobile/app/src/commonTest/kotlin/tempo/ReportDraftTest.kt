package tempo

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlinx.serialization.json.Json
import kotlin.coroutines.Continuation
import kotlin.coroutines.EmptyCoroutineContext
import kotlin.coroutines.resume
import kotlin.coroutines.startCoroutine
import kotlin.coroutines.suspendCoroutine

class ReportDraftTest {
    private val row = Record(id = 7, name = "Клиент", rev = 12)

    @Test
    fun lostSaveResponseCanBeReconciledUsingFourOrderedAttachments() {
        val images = List(4) { "/image/saved-$it" }
        val payload = kotlin.io.encoding.Base64.encode(ByteArray(600_000) { 37 })
        val change = Save("report", row.id, "2026-12-20", row.rev, listOf(null, null, null, null),
            " Заметка ", List(4) { "data:image/jpeg;base64,$payload" })
        val saved = row.copy(rev = 13, sent = 1, note = "Заметка", values = change.values, images = images)
        val reads = mutableListOf<String>()
        val draft = ReportDraft(row).apply {
            photos = change.images
            note = change.note
        }
        var pending: Continuation<ByteArray>? = null
        var result: Result<Boolean>? = null
        val reconcile: suspend () -> Boolean = {
            matchesSubmittedReport(change, saved) { path ->
                reads += path
                suspendCoroutine { pending = it }
            }
        }
        reconcile.startCoroutine(object : Continuation<Boolean> {
            override val context = EmptyCoroutineContext
            override fun resumeWith(value: Result<Boolean>) { result = value }
        })
        repeat(4) {
            assertNull(result)
            assertEquals(4, draft.snapshot?.input?.photos?.size)
            requireNotNull(pending).resume(ByteArray(600_000) { 37 })
        }
        assertEquals(true, result?.getOrThrow())
        assertEquals(images, reads)
    }

    @Test
    fun answeredReportRequiresAnActualNormalizedEdit() {
        val answered = row.copy(sent = 1, reply = "Готово", note = "Заметка",
            values = listOf(1800.0, null, null, null), images = listOf("/image/saved"))
        val draft = ReportDraft(answered)
        assertFalse(draft.editing)
        draft.edit()
        draft.note = "  Заметка  "
        draft.fields = listOf("1800,0", "", "", "")
        assertFalse(draft.canSend)
        draft.note = "Исправлено"
        assertTrue(draft.canSend)
    }

    @Test
    fun orderedBatchesKeepSuccessfulPhotosAndCancellationKeepsTheDraft() {
        val draft = ReportDraft(row)
        draft.importPhotos(PhotoImport(1, listOf("one", "two"), failures = 1))
        assertEquals(2, draft.photoSlots)
        val warning = draft.error
        draft.importPhotos(PhotoImport(2, emptyList()))
        assertEquals(warning, draft.error)
        draft.importPhotos(PhotoImport(3, listOf("three", "four", "over limit")))
        assertEquals(0, draft.photoSlots)
        val disk = Json.encodeToString(requireNotNull(draft.snapshot))
        val restored = ReportDraft(row, Json.decodeFromString(disk))
        assertEquals(listOf("one", "two", "three", "four"), restored.photos)
        assertTrue(restored.validValues)
        assertTrue(restored.canSend)
    }

    @Test
    fun reviewingAConflictKeepsInputAndRequiresRemovalOfDeletedServerPhotos() {
        val original = row.copy(sent = 1, images = listOf("/image/old"))
        val draft = ReportDraft(original)
        draft.edit()
        draft.note = "Локальный комментарий"
        val latest = original.copy(rev = 13, note = "Сервер", images = emptyList())
        draft.showConflict(latest)
        assertFalse(draft.canSend)
        draft.keepEditsAfterReview()
        assertFalse(draft.canSend)
        assertEquals("Локальный комментарий", draft.note)
        draft.photos = listOf("new")
        assertTrue(draft.canSend)
        assertEquals(13, draft.revisionFor(latest))
    }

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
