package tempo

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue

class ProgramTextImportTest {
    private val calendar = ProgramCalendar("2026-12-28")

    @Test
    fun importsTheThreePilotWorkoutsWithSetsAndReps() {
        val result = parseProgramText(
            """
                Сегодня · Full body
                Goblet squat 3x10
                Dumbbell press 3x10
                Lat pulldown 3x12

                Через 2 дня · Upper body
                Incline press 3x10
                Cable row 4x10
                Lateral raise 3x15

                Через 4 дня · Lower body
                Leg press 4x10
                Romanian deadlift 3x8
                Calf raise 3x15
            """.trimIndent(),
            calendar,
        )

        assertEquals(
            listOf(
                LessonDraft("2026-12-28", "Full body", "Goblet squat 3x10\nDumbbell press 3x10\nLat pulldown 3x12"),
                LessonDraft("2026-12-30", "Upper body", "Incline press 3x10\nCable row 4x10\nLateral raise 3x15"),
                LessonDraft("2027-01-01", "Lower body", "Leg press 4x10\nRomanian deadlift 3x8\nCalf raise 3x15"),
            ),
            assertIs<ProgramTextImport.Ready>(result).lessons,
        )
    }

    @Test
    fun keepsUndatedTitlesAndExerciseBulletsAndHandlesWindowsLineEndings() {
        val text = "\r\n  День 1  \r\n  • Присед 3 × 8  \r\n  2. Жим 4 × 6\r\n \t\r\n\r\n" +
            "Понедельник · Верх тела\r\nТяга 4 × 12\r\n\r\nЧерез силу · Ноги\r\nВыпады 3 × 10\r\n"
        assertEquals(
            listOf(
                LessonDraft("", "День 1", "• Присед 3 × 8\n2. Жим 4 × 6"),
                LessonDraft("", "Понедельник · Верх тела", "Тяга 4 × 12"),
                LessonDraft("", "Через силу · Ноги", "Выпады 3 × 10"),
            ),
            assertIs<ProgramTextImport.Ready>(parseProgramText(text, calendar)).lessons,
        )
    }

    @Test
    fun importsTelegramHeadingsWithSpacedHyphensAndDashes() {
        val text = "Завтра - Ноги\nПрисед\n\nСегодня – Спина\nТяга\n\n" +
            "2026-12-30 — Плечи\nЖим\n\n31.12.2026: Руки\nСгибания"
        assertEquals(
            listOf(
                LessonDraft("2026-12-29", "Ноги", "Присед"),
                LessonDraft("2026-12-28", "Спина", "Тяга"),
                LessonDraft("2026-12-30", "Плечи", "Жим"),
                LessonDraft("2026-12-31", "Руки", "Сгибания"),
            ),
            assertIs<ProgramTextImport.Ready>(parseProgramText(text, calendar)).lessons,
        )
    }

    @Test
    fun keepsDashesInTitlesWithoutADateSeparator() {
        for (title in listOf("День 1 - Ноги", "Верх – Спина", "Сегодня-Спина", "Завтра–Ноги")) {
            val result = parseProgramText("$title\nТяга", calendar)
            assertEquals(LessonDraft("", title, "Тяга"), assertIs<ProgramTextImport.Ready>(result).lessons.single())
        }
    }

    @Test
    fun recognizesExplicitDatesAndRelativeDayForms() {
        val headings = listOf(
            "2027-01-03 · Ноги · Вариант А",
            "31.12.2026 · Руки",
            "Завтра · Плечи",
            "Через 5 дней · Спина",
            "Через 21 день · Грудь",
        )
        val result = parseProgramText(headings.joinToString("\n\n") { "$it\nУпражнение 3 × 10" }, calendar)
        val lessons = assertIs<ProgramTextImport.Ready>(result).lessons
        assertEquals(listOf("2027-01-03", "2026-12-31", "2026-12-29", "2027-01-02", "2027-01-18"), lessons.map { it.date })
        assertEquals("Ноги · Вариант А", lessons.first().title)
    }

    @Test
    fun rejectsInvalidDatesAtTheRelevantBlock() {
        assertInvalid("2027-02-29 - Ноги\nПрисед", "Занятие 1", "Проверь дату")
        assertInvalid("Через -1 день – Спина\nТяга", "Занятие 1", "Проверь дату")
        for (date in listOf("2027-02-29", "29.02.2027", "2027-1-02", "Через -1 день", "Через пару дней")) {
            assertInvalid("День 1\nЖим\n\n$date · Ноги\nПрисед", "Занятие 2", "Проверь дату")
        }
    }

    @Test
    fun rejectsDuplicateDatesAcrossDateFormats() {
        assertInvalid("Завтра · Грудь\nЖим\n\n29.12.2026 · Ноги\nПрисед", "Занятие 2", "2026-12-29", "уже указана")
    }

    @Test
    fun rejectsDatesOutsideTheCalendarWindow() {
        for (date in listOf("27.12.2026", "2027-06-27", "Через 181 день")) {
            assertInvalid("$date · Ноги\nПрисед", "Занятие 1", "вне расписания")
        }
        assertIs<ProgramTextImport.Ready>(parseProgramText("2027-06-26 · Ноги\nПрисед", calendar))
    }

    @Test
    fun rejectsMissingTitleAndExerciseLines() {
        assertInvalid("  \r\n\t", "Вставь текст")
        assertInvalid("Сегодня · \nПрисед", "Занятие 1", "Укажи название")
        assertInvalid("Ноги\nПрисед\n\nРуки\n\n", "Занятие 2", "Добавь хотя бы одно упражнение")
    }

    @Test
    fun rejectsInputAboveTheProgramAndFieldLimits() {
        assertInvalid(List(61) { "Ноги\nПрисед" }.joinToString("\n\n"), "Занятие 61", "60 занятий")
        assertInvalid((listOf("Ноги") + List(41) { "Присед" }).joinToString("\n"), "Занятие 1", "40 упражнений")
        assertInvalid("${"Н".repeat(101)}\nПрисед", "Занятие 1", "100 символов")
        assertInvalid("Ноги\nВыпады\n${"П".repeat(161)}", "Занятие 1", "упражнении 2", "160 символов")
        assertInvalid("Я".repeat(32_769), "64 КБ")
    }

    private fun assertInvalid(text: String, vararg messageParts: String) {
        val result = assertIs<ProgramTextImport.Invalid>(parseProgramText(text, calendar))
        for (part in messageParts) assertTrue(part in result.message, result.message)
    }
}
