package tempo

import kotlinx.datetime.DateTimeUnit
import kotlinx.datetime.LocalDate
import kotlinx.datetime.isoDayNumber
import kotlinx.datetime.plus

internal const val programLessonLimit = 60

internal enum class ScheduleResult { Applied, Occupied, OutsideWindow, LessonLimit, EmptyWeek, Started }

internal class ProgramCalendar(today: String, last: String? = null) {
    val today = LocalDate.parse(today)
    val last = last?.let(LocalDate::parse) ?: this.today.plus(180, DateTimeUnit.DAY)

    fun allows(date: LocalDate): Boolean = date in today..last
}

internal fun weekStart(date: LocalDate): LocalDate =
    date.plus(1 - date.dayOfWeek.isoDayNumber, DateTimeUnit.DAY)

internal fun programDate(value: String): LocalDate? = try {
    LocalDate.parse(value).takeIf { it.toString() == value }
} catch (_: IllegalArgumentException) {
    null
}
