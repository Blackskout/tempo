package tempo

import kotlinx.datetime.DateTimeUnit
import kotlinx.datetime.LocalDate
import kotlinx.datetime.daysUntil
import kotlinx.datetime.plus

internal sealed interface ProgramTextImport {
    data class Ready(val lessons: List<LessonDraft>) : ProgramTextImport
    data class Invalid(val message: String) : ProgramTextImport
}

private const val programTextByteLimit = 64 * 1024
private const val programTitleLimit = 100
private const val programExerciseLimit = 40
private const val programExerciseLengthLimit = 160
private val blockSeparator = Regex("\n{2,}")
private val dateSeparator = Regex("""(?:[\s\u00A0\u202F]+[·—–-]|:)(?:[\s\u00A0\u202F]+|$)""")
private val numericDatePrefix = Regex("""[0-9]+[-.][0-9]+[-.][0-9]+""")
private val dottedDate = Regex("""([0-9]{2})\.([0-9]{2})\.([0-9]{4})""")
private val relativeDatePrefix = Regex("""через(?:\s+(?:[+-]?[0-9].*|.*(?:день|дня|дней)))?""")
private val relativeDate = Regex("""через\s+([0-9]+)\s+(?:день|дня|дней)""")

internal fun parseProgramText(input: String, calendar: ProgramCalendar): ProgramTextImport {
    if (input.length > programTextByteLimit || input.encodeToByteArray().size > programTextByteLimit) {
        return ProgramTextImport.Invalid("Текст программы превышает 64 КБ.")
    }
    val text = input.lineSequence().map(String::trim).joinToString("\n").trim()
    if (text.isEmpty()) return ProgramTextImport.Invalid("Вставь текст программы.")

    val blocks = text.split(blockSeparator)
    val lessons = mutableListOf<LessonDraft>()
    val dates = mutableSetOf<LocalDate>()
    val lastOffset = calendar.today.daysUntil(calendar.last)
    val chooseDate = "Выбери дату с ${calendar.today} по ${calendar.last}."
    for ((index, block) in blocks.withIndex()) {
        fun invalid(reason: String) = ProgramTextImport.Invalid("Занятие ${index + 1} · $reason")

        if (index >= programLessonLimit) return invalid("В программе может быть до $programLessonLimit занятий.")
        val lines = block.lines()
        val header = lines.first()
        var title = header
        var date: LocalDate? = null
        val separator = dateSeparator.find(header)
        if (separator != null) {
            val prefix = header.substring(0, separator.range.first).trim().lowercase()
                .replace('\u00A0', ' ').replace('\u202F', ' ')
            if (isDatePrefix(prefix)) {
                title = header.substring(separator.range.last + 1)
                val days = relativeDays(prefix)
                date = if (days == null) {
                    importAbsoluteDate(prefix) ?: return invalid(
                        "Проверь дату. Используй ГГГГ-ММ-ДД, ДД.ММ.ГГГГ, «Сегодня», «Завтра» или «Через 2 дня»."
                    )
                } else {
                    val offset = days.toIntOrNull()
                    if (offset == null || offset > lastOffset) return invalid("Дата вне расписания. $chooseDate")
                    calendar.today.plus(offset, DateTimeUnit.DAY)
                }
                if (!calendar.allows(date)) {
                    return invalid("Дата $date вне расписания. $chooseDate")
                }
                if (!dates.add(date)) return invalid("Дата $date уже указана в программе.")
            }
        }

        if (title.isBlank()) return invalid("Укажи название.")
        if (title.length > programTitleLimit) return invalid("В названии может быть до $programTitleLimit символов.")
        val exercises = lines.drop(1)
        if (exercises.isEmpty()) return invalid("Добавь хотя бы одно упражнение.")
        if (exercises.size > programExerciseLimit) {
            return invalid("В занятии может быть до $programExerciseLimit упражнений.")
        }
        val longExercise = exercises.indexOfFirst { it.length > programExerciseLengthLimit }
        if (longExercise >= 0) {
            return invalid("В упражнении ${longExercise + 1} может быть до $programExerciseLengthLimit символов.")
        }
        lessons += LessonDraft(date?.toString().orEmpty(), title, exercises.joinToString("\n"))
    }
    return ProgramTextImport.Ready(lessons)
}

private fun isDatePrefix(prefix: String): Boolean = prefix == "сегодня" || prefix == "завтра" ||
    numericDatePrefix.matches(prefix) || relativeDatePrefix.matches(prefix)

private fun relativeDays(prefix: String): String? = when (prefix) {
    "сегодня" -> "0"
    "завтра" -> "1"
    else -> relativeDate.matchEntire(prefix)?.groupValues?.get(1)
}

private fun importAbsoluteDate(prefix: String): LocalDate? {
    val dotted = dottedDate.matchEntire(prefix) ?: return programDate(prefix)
    val (_, day, month, year) = dotted.groupValues
    return programDate("$year-$month-$day")
}
