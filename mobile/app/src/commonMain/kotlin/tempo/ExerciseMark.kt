package tempo

internal class ExerciseMark private constructor(
    private val account: Long,
    private val day: String,
    private val schedule: List<Lesson>,
    val change: ExerciseChange,
) {
    fun request(current: State, program: Program?): Save? {
        if (current.u.id != account || current.u.coach == null ||
            current.d != day || current.today != day || program?.matchesSchedule(schedule) != true
        ) return null
        val row = current.rows.singleOrNull()?.takeIf { it.id == account } ?: return null
        val lesson = schedule.singleOrNull { it.date == day } ?: return null
        if (row.title != lesson.title || row.ex != lesson.ex) return null
        return Save("ticks", row.id, day, row.rev, marks = listOf(change))
    }

    fun applied(current: State): Boolean =
        (change.i in current.rows.single().done) == change.done

    companion object {
        fun forExercise(current: State, program: Program?, index: Int, done: Boolean): ExerciseMark? {
            val schedule = program?.sessions?.map { it.copy(done = emptyList()) } ?: return null
            val lesson = schedule.singleOrNull { it.date == current.d } ?: return null
            if (index !in lesson.ex.indices) return null
            val mark = ExerciseMark(current.u.id, current.d, schedule, ExerciseChange(index, done))
            return mark.takeIf { it.request(current, program) != null }
        }
    }
}
