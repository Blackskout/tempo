package tempo

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ExerciseMarkTest {
    private val today = "2026-12-21"
    private val lesson = Lesson(today, "Ноги", listOf("Присед", "Выпад", "Присед"))
    private val next = Lesson("2026-12-22", "Руки", listOf("Жим"))
    private val program = Program(listOf(lesson, next), "before")
    private val row = Record(7, "Клиент", 2, ex = lesson.ex, title = lesson.title)
    private val current = State(Profile(row.id, row.name, coach = 4), listOf(row), today, today)

    @Test
    fun retryUsesFreshRevisionAndKeepsDesiredStateAfterLostResponse() {
        val mark = assertNotNull(ExerciseMark.forExercise(current, program, 2, true))
        val beforeWrite = assertNotNull(mark.request(current, program))
        assertEquals("ticks", beforeWrite.action)
        assertEquals(listOf(ExerciseChange(2, true)), beforeWrite.marks)
        assertFalse(mark.applied(current))

        val committed = current.copy(rows = listOf(row.copy(rev = 3, done = listOf(2))))
        val refreshed = program.copy(sessions = listOf(lesson.copy(done = listOf(2)), next), stamp = "after")
        val replay = assertNotNull(mark.request(committed, refreshed))
        assertEquals(3, replay.rev)
        assertEquals(beforeWrite.marks, replay.marks)
        assertTrue(mark.applied(committed))

        val clear = assertNotNull(ExerciseMark.forExercise(committed, refreshed, 2, false))
        assertEquals(listOf(ExerciseChange(2, false)), clear.request(committed, refreshed)?.marks)
        assertFalse(clear.applied(committed))
        assertTrue(clear.applied(current))
    }

    @Test
    fun retryRejectsAnotherAccountDayOrProgram() {
        val mark = assertNotNull(ExerciseMark.forExercise(current, program, 2, true))
        assertNull(mark.request(current.copy(u = current.u.copy(id = 8)), program))
        assertNull(mark.request(current.copy(d = next.date, today = next.date), program))
        assertNull(mark.request(current.copy(today = next.date), program))
        assertNull(mark.request(current, program.copy(sessions = listOf(lesson, next.copy(title = "Спина")))))

        val changedOrder = listOf("Присед", "Присед", "Выпад")
        val changedRow = current.copy(rows = listOf(row.copy(rev = 3, ex = changedOrder)))
        assertNull(mark.request(changedRow, program))
        assertNull(mark.request(changedRow, program.copy(sessions = listOf(lesson.copy(ex = changedOrder), next))))
    }
}
