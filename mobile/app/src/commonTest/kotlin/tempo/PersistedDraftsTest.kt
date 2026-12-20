package tempo

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.serialization.json.Json

class PersistedDraftsTest {
    private val origin = "http://tempo.example"
    private val today = "2026-12-20"
    private val server = Program(listOf(Lesson(today, "Исходная", listOf("Присед"))), "r1")

    @Test
    fun pastReportListShowsOnlyEarlierDraftsFromCurrentEnrollment() {
        val files = listOf(
            reportDraftFile(origin, 7, "2026-12-18"),
            reportDraftFile(origin, 7, "2026-12-19"),
            reportDraftFile(origin, 7, "2026-12-17"),
            reportDraftFile(origin, 7, today),
            reportDraftFile(origin, 7, "2026-12-21"),
            reportDraftFile(origin, 70, "2026-12-19"),
            reportDraftFile("http://other.example", 7, "2026-12-19"),
            reportDraftFile(origin, 7, "2026-12-19") + ".new",
            programDraftFile(origin, 7, 9),
        )
        assertEquals(listOf("2026-12-19", "2026-12-18"), pastReportDays(files, origin, 7, "2026-12-18", today))
    }

    @Test
    fun continuesNewProgramWithPartialDatesAndUntrimmedExercises() {
        val draft = ProgramDraft(today, null)
        assertNull(draft.snapshot)
        draft.lessons = listOf(LessonDraft(today, "Первая", "Присед\n "), LessonDraft("2026-12-", "Вторая", ""))
        val disk = Json.encodeToString(requireNotNull(draft.snapshot))
        val recovered = ProgramDraft("2026-12-21", null, Json.decodeFromString(disk))
        assertEquals("2026-12-", recovered.lessons[1].date)
        assertEquals("Присед\n ", recovered.lessons[0].exercises)
    }

    @Test
    fun preservesLocalChangesOnConflictUntilCoachReviewsServerVersion() {
        val original = ProgramDraft(today, server)
        original.lessons = listOf(LessonDraft(today, "Моя правка", "Присед"))
        val editedOnServer = Program(listOf(Lesson(today, "С сервера", listOf("Тяга"))), "r2")
        val reopened = ProgramDraft(today, editedOnServer, original.snapshot)
        assertTrue(reopened.conflictsWith(editedOnServer))
        assertEquals("Моя правка", reopened.lessons.single().title)
        assertEquals("r1", reopened.baseStamp)
        reopened.reviewed(editedOnServer)
        assertEquals("r2", reopened.snapshot?.baseStamp)
        assertEquals("Моя правка", reopened.lessons.single().title)
        assertTrue(reopened.conflictsWith(editedOnServer.copy(stamp = "r3")))
        reopened.confirmSaved()
        assertNull(reopened.snapshot)
    }

    @Test
    fun invitationAndExistingClientsHaveSeparateDrafts() {
        val invite = programDraftFile(origin, 7, null)
        val client = programDraftFile(origin, 7, 9)
        assertNotEquals(invite, client)
        assertNotEquals(client, programDraftFile(origin, 8, 9))
        assertNotEquals(client, programDraftFile(origin, 7, 10))
    }
}
