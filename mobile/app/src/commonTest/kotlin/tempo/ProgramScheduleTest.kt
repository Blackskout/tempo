package tempo

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class ProgramScheduleTest {
    private val today = "2026-12-28"
    private val dates = ProgramCalendar(today)
    private val squats = LessonDraft("2026-12-28", "Ноги", "Присед 3 × 8")
    private val rest = LessonDraft("2027-01-03", "День отдыха", "", rest = true, required = true)

    private fun draft(vararg items: LessonDraft) = ProgramDraft(today, null).apply { lessons = items.toList() }

    @Test
    fun copiesTheWholeMondayWeekAcrossNewYear() {
        val program = draft(squats, rest)
        assertEquals(ScheduleResult.Applied, program.copyWeek("2026-12-31", dates))
        assertEquals(listOf(squats, rest, squats.copy(date = "2027-01-04"), rest.copy(date = "2027-01-10")), program.lessons)
    }

    @Test
    fun occupiedDatesPreventPartialWeekCopiesOrLessonMoves() {
        val collision = squats.copy(date = "2027-01-10", title = "Уже запланировано")
        val program = draft(squats, rest, collision)
        assertEquals(ScheduleResult.Occupied, program.copyWeek("2026-12-28", dates))
        assertEquals(ScheduleResult.Occupied, program.scheduleLesson(0, rest.date, dates))
        assertEquals(listOf(squats, rest, collision), program.lessons)
    }

    @Test
    fun importedLessonsReplaceOnlyTheInitialPlaceholderAndSurviveDraftRestore() {
        val upper = squats.copy(date = "", title = "Верх")
        val lower = squats.copy(date = "", title = "Низ")
        val program = ProgramDraft(today, null)
        assertEquals(ProgramImportResult.Added, program.appendImported(listOf(squats, upper)))
        assertEquals(ProgramImportResult.Added, program.appendImported(listOf(lower)))
        assertEquals(listOf(squats, upper, lower), program.lessons)
        val restored = ProgramDraft(today, null, checkNotNull(program.snapshot))
        assertEquals(program.lessons, restored.lessons)
    }

    @Test
    fun oneOccupiedImportDateLeavesTheEntireDraftUntouched() {
        val program = draft(squats)
        val later = squats.copy(date = "2026-12-30", title = "Верх")
        val collision = squats.copy(title = "Новые ноги")
        assertEquals(ProgramImportResult.Occupied, program.appendImported(listOf(later, collision)))
        assertEquals(ProgramImportResult.Occupied, program.appendImported(listOf(later, later.copy(title = "Новый верх"))))
        assertEquals(listOf(squats), program.lessons)
    }

    @Test
    fun copiesAndMovesKeepTheExerciseText() {
        val program = draft(squats)
        assertEquals(ScheduleResult.Applied, program.scheduleLesson(0, "2027-01-02", dates, copy = true))
        assertEquals(ScheduleResult.Applied, program.scheduleLesson(0, "2026-12-30", dates))
        assertEquals(listOf(squats.copy(date = "2026-12-30"), squats.copy(date = "2027-01-02")), program.lessons)
    }

    @Test
    fun invalidPastAndOutsideWindowDatesAreRejected() {
        val program = draft(squats)
        for (day in listOf("2026-12-27", "2027-02-29", "2027-06-27")) {
            assertEquals(ScheduleResult.OutsideWindow, program.scheduleLesson(null, day, dates))
        }
        assertEquals(ScheduleResult.Applied, program.scheduleLesson(null, "2027-06-26", dates))
        assertEquals("2027-06-26", program.lessons.last().date)
    }

    @Test
    fun aStartedLessonCanBeCopiedWithItsDateAndMarksLeftInPlace() {
        val started = Lesson(squats.date, squats.title, listOf(squats.exercises), done = listOf(0))
        val server = Program(listOf(started), "started")
        val program = ProgramDraft(today, server)
        val startedDates = setOf(squats.date)
        assertEquals(ScheduleResult.Started, program.scheduleLesson(0, "2026-12-29", dates, started = startedDates))
        assertEquals(ScheduleResult.Applied, program.scheduleLesson(0, "2026-12-29", dates, started = startedDates, copy = true))
        assertEquals(listOf(squats, squats.copy(date = "2026-12-29")), program.lessons)
        assertEquals(emptyList(), program.lessons.last().lesson().done)
        assertTrue(server.matchesSchedule(listOf(squats.lesson())))
        assertFalse(server.matchesSchedule(program.lessons.map(LessonDraft::lesson)))
    }

    @Test
    fun aFreshServerMarkDetectedAfterMovingRequiresTheOriginalDate() {
        val moved = squats.copy(date = "2026-12-30")
        val program = draft(moved)
        val marked = Lesson(squats.date, squats.title, listOf(squats.exercises), done = listOf(0))
        val server = Program(listOf(marked), "new stamp")
        val missing = program.missingStartedLessons(server)
        assertEquals(listOf(marked), missing)
        program.restoreStartedLessons(missing)
        assertEquals(emptyList(), program.missingStartedLessons(server))
        assertEquals(listOf(moved, squats), program.lessons)
    }

    @Test
    fun weekRepeatRespectsTheSixtyLessonLimit() {
        val laterLessons = List(59) { index ->
            val month = index / 28 + 2
            val day = (index % 28 + 1).toString().padStart(2, '0')
            squats.copy(date = "2027-0$month-$day")
        }
        val program = draft(squats, *laterLessons.toTypedArray())
        assertEquals(ScheduleResult.LessonLimit, program.copyWeek("2027-01-01", dates))
        assertEquals(60, program.lessons.size)
    }
}
