package tempo

import kotlin.test.Test
import kotlin.test.assertEquals

class CoachNavigationTest {
    @Test
    fun returnFromAnotherDateKeepsOriginalReportWithUpdatedQueue() {
        val today = "2026-12-22"
        val queued = Pending(7, "Клиент", "2026-12-21")
        val archived = Pending(7, "Клиент", "2026-12-20")
        val opened = State(
            Profile(4, "Тренер", null), listOf(Record(7, "Клиент", 2, sent = 123)),
            queued.day, today, listOf(queued, archived),
        )
        val afterAnswer = opened.copy(
            d = archived.day,
            rows = listOf(Record(7, "Клиент", 4, sent = 100, reply = "Готово")),
            queue = listOf(queued),
        )

        val returned = opened.restoreWithLatestQueue(afterAnswer)

        assertEquals(queued.day, returned.d)
        assertEquals(opened.rows, returned.rows)
        assertEquals(listOf(queued), returned.queue)
    }

    @Test
    fun returnFromSameDateKeepsFreshReport() {
        val day = "2026-12-21"
        val opened = State(Profile(4, "Тренер", null), listOf(Record(7, "Клиент", 2)), day, day)
        val refreshed = opened.copy(rows = listOf(Record(7, "Клиент", 3, sent = 500)))
        assertEquals(refreshed, opened.restoreWithLatestQueue(refreshed))
    }
}
