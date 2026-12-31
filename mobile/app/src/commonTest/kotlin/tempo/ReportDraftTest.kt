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
import kotlin.coroutines.resumeWithException
import kotlin.io.encoding.Base64
import kotlin.coroutines.startCoroutine
import kotlin.coroutines.suspendCoroutine

class ReportDraftTest {
    private val row = Record(id = 7, name = "Клиент", rev = 12)

    @Test
    fun lostSaveResponseKeepsFourLargePhotosUntilOrderedServerCopiesAreConfirmed() {
        val day = "2026-12-20"
        val images = List(4) { "/image/saved-$it" }
        val payloads = List(4) { index -> ByteArray(600_000) { index.toByte() } }
        val change = Save("report", row.id, day, row.rev, listOf(null, null, null, null),
            " Заметка ", payloads.map { "data:image/jpeg;base64,${Base64.encode(it)}" })
        val saved = row.copy(rev = 13, sent = 1, note = "Заметка", values = change.values, images = images)
        val server = State(Profile(row.id, row.name, coach = 8), listOf(saved), day, "2026-12-21")
        val draft = ReportDraft(row).apply {
            photos = change.images
            note = change.note
        }
        var pendingUpload: Continuation<Int>? = null
        var uploadResult: Result<State?>? = null
        val upload: suspend () -> State? = {
            draft.submit(change, { suspendCoroutine { pendingUpload = it } },
                { error("Upload did not return a conflict") }, { error("No photo read expected yet") })
        }
        upload.startCoroutine(object : Continuation<State?> {
            override val context = EmptyCoroutineContext
            override fun resumeWith(result: Result<State?>) { uploadResult = result }
        })
        assertNull(uploadResult)
        assertEquals(change.images, draft.snapshot?.input?.photos)
        requireNotNull(pendingUpload).resumeWithException(IllegalStateException("Response lost"))
        assertTrue(uploadResult?.isFailure == true)

        val disk = Json.encodeToString(requireNotNull(draft.snapshot))
        val restored = ReportDraft(saved, Json.decodeFromString(disk))
        assertEquals(change.images, restored.photos)
        assertEquals(change.note, restored.note)
        restored.edit()

        val reads = mutableListOf<String>()
        var pendingRead: Continuation<ByteArray>? = null
        var retryResult: Result<State?>? = null
        val retry: suspend () -> State? = {
            restored.submit(
                change.copy(rev = restored.revisionFor(saved)),
                { throw ApiFailure(409, "Данные изменились") },
                { requestedDay ->
                    assertEquals(day, requestedDay)
                    server
                },
                { path ->
                    reads += path
                    suspendCoroutine { pendingRead = it }
                },
            )
        }
        retry.startCoroutine(object : Continuation<State?> {
            override val context = EmptyCoroutineContext
            override fun resumeWith(result: Result<State?>) { retryResult = result }
        })
        payloads.forEach {
            assertNull(retryResult)
            assertEquals(change.images, restored.snapshot?.input?.photos)
            requireNotNull(pendingRead).resume(it)
        }
        assertEquals(server, retryResult?.getOrThrow())
        assertEquals(images, reads)
        assertTrue(restored.awaitingRefresh)
        assertNull(restored.snapshot)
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
    fun reopeningASentReportRequiresAnExplicitEditWithSavedChanges() {
        val sent = row.copy(sent = 1, note = "На сервере")
        val edited = ReportDraft(sent).apply {
            edit()
            note = "Черновик"
            importPhotos(PhotoImport(1, listOf("local photo")))
        }
        val disk = Json.encodeToString(requireNotNull(edited.snapshot))
        val reopened = ReportDraft(sent, Json.decodeFromString(disk))

        assertFalse(reopened.editing)
        assertFalse(reopened.canSend)
        reopened.edit()
        assertTrue(reopened.canSend)
        assertEquals("Черновик", reopened.note)
        assertEquals(listOf("local photo"), reopened.photos)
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
    fun changingOnlyAttachmentOrderIsAnEdit() {
        val original = row.copy(sent = 1, images = listOf("/image/first", "/image/second"))
        val draft = ReportDraft(original)
        draft.edit()
        assertFalse(draft.canSend)
        draft.movePhotoEarlier(1)
        assertEquals(original.images.reversed(), draft.snapshot?.input?.photos)
        assertTrue(draft.validValues)
        assertTrue(draft.canSend)
        draft.movePhotoEarlier(1)
        assertFalse(draft.canSend)
    }

    @Test
    fun cleanFirstReportSwitchesToReadingWhenItAppearsOnTheServer() {
        val draft = ReportDraft(row)
        assertTrue(draft.editing)
        draft.refresh(row.copy(rev = 13, sent = 1, note = "Отправлен с другого устройства"))
        assertFalse(draft.editing)
        assertFalse(draft.canSend)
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
