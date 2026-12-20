package tempo

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.datetime.DateTimeUnit
import kotlinx.datetime.plus
import kotlinx.serialization.Serializable

@Serializable
internal data class LessonDraft(
    val date: String,
    val title: String,
    val exercises: String,
    val rest: Boolean = false,
    val required: Boolean = false,
) {
    fun lesson(): Lesson = Lesson(date.trim(), title.trim(), exercises.lines().map(String::trim)
        .filter(String::isNotEmpty), rest, required)
}

@Serializable
internal data class ProgramDraftSnapshot(val lessons: List<LessonDraft>, val baseStamp: String?)

internal enum class ProgramImportResult { Added, Occupied, LessonLimit }

internal class ProgramDraft(today: String, program: Program?, stored: ProgramDraftSnapshot? = null) :
    LocalDraft<ProgramDraftSnapshot> {
    private var baseline by mutableStateOf(program?.toDrafts() ?: listOf(LessonDraft(today, "", "")))
    var lessons by mutableStateOf(stored?.lessons ?: baseline)
    var baseStamp by mutableStateOf(if (stored == null) program?.stamp else stored.baseStamp)
        private set
    override var storedSnapshot by mutableStateOf(stored)
    override var storageError by mutableStateOf(false)
    var awaitingRefresh by mutableStateOf(false)
        private set

    override val snapshot: ProgramDraftSnapshot?
        get() = if (!awaitingRefresh && lessons != baseline) ProgramDraftSnapshot(lessons, baseStamp) else null

    fun conflictsWith(program: Program): Boolean = snapshot != null && baseStamp != program.stamp

    fun appendImported(imported: List<LessonDraft>): ProgramImportResult {
        val initialLesson = baseline.singleOrNull()
        val onlyPlaceholder = baseStamp == null && lessons == baseline &&
            initialLesson != null && initialLesson.title.isEmpty() && initialLesson.exercises.isEmpty()
        val existing = if (onlyPlaceholder) emptyList() else lessons
        if (existing.size + imported.size > programLessonLimit) return ProgramImportResult.LessonLimit
        val dates = imported.map(LessonDraft::date).filter(String::isNotEmpty)
        val uniqueDates = dates.toSet()
        if (uniqueDates.size != dates.size || existing.any { it.date in uniqueDates }) {
            return ProgramImportResult.Occupied
        }
        lessons = existing + imported
        return ProgramImportResult.Added
    }

    fun scheduleLesson(
        index: Int?,
        date: String,
        calendar: ProgramCalendar,
        started: Set<String> = emptySet(),
        copy: Boolean = false,
    ): ScheduleResult {
        val day = programDate(date)
        if (day == null || !calendar.allows(day)) return ScheduleResult.OutsideWindow
        val source = index?.let { lessons[it] }
        val adding = source == null || copy
        if (!adding && source?.date == date) return ScheduleResult.Applied
        if (!adding && source?.date in started) return ScheduleResult.Started
        if (lessons.any { it.date == date }) return ScheduleResult.Occupied
        if (adding && lessons.size >= programLessonLimit) return ScheduleResult.LessonLimit
        val scheduled = source?.copy(date = date) ?: LessonDraft(date, "", "")
        lessons = if (adding) lessons + scheduled else lessons.mapIndexed { i, lesson ->
            if (i == index) scheduled else lesson
        }
        return ScheduleResult.Applied
    }

    fun copyWeek(anchor: String, calendar: ProgramCalendar): ScheduleResult {
        val selected = programDate(anchor) ?: return ScheduleResult.OutsideWindow
        val first = weekStart(selected)
        val next = first.plus(7, DateTimeUnit.DAY)
        val copies = lessons.mapNotNull { lesson ->
            val date = programDate(lesson.date) ?: return@mapNotNull null
            if (date < first || date >= next) return@mapNotNull null
            lesson to date.plus(7, DateTimeUnit.DAY)
        }
        if (copies.isEmpty()) return ScheduleResult.EmptyWeek
        if (lessons.size + copies.size > programLessonLimit) return ScheduleResult.LessonLimit
        if (copies.any { (_, date) -> !calendar.allows(date) }) return ScheduleResult.OutsideWindow
        val existingDates = lessons.map { it.date }.toSet()
        val newDates = copies.map { (_, date) -> date.toString() }.toSet()
        if (newDates.size != copies.size || newDates.any { it in existingDates }) return ScheduleResult.Occupied
        lessons = lessons + copies.map { (lesson, date) -> lesson.copy(date = date.toString()) }
        return ScheduleResult.Applied
    }

    fun missingStartedLessons(program: Program): List<Lesson> {
        val plannedTrainingDates = lessons.filterNot { it.rest }.map { it.date }.toSet()
        return program.sessions.filter { it.done.isNotEmpty() && it.date !in plannedTrainingDates }
    }

    fun restoreStartedLessons(started: List<Lesson>) {
        val dates = started.map { it.date }.toSet()
        lessons = lessons.filterNot { it.date in dates } + started.map(Lesson::toDraft)
    }

    fun reviewed(program: Program) {
        baseline = program.toDrafts()
        baseStamp = program.stamp
    }

    fun confirmSaved() {
        awaitingRefresh = true
    }

    fun accept(program: Program) {
        reviewed(program)
        lessons = baseline
        awaitingRefresh = false
    }
}

private fun Program.toDrafts(): List<LessonDraft> = sessions.map(Lesson::toDraft)

private fun Lesson.toDraft() = LessonDraft(date, title, ex.joinToString("\n"), rest, required)
