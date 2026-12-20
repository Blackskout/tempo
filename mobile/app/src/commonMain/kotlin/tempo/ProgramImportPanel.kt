package tempo

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.unit.dp

@Composable
internal fun ProgramImportPanel(
    calendar: ProgramCalendar,
    draft: ProgramDraft,
    enabled: Boolean,
    onImported: () -> Unit,
) {
    val focus = LocalFocusManager.current
    var expanded by remember { mutableStateOf(false) }
    var text by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var imported by remember { mutableStateOf(false) }
    if (expanded) {
        Panel {
            MutedText("Первая строка — название, дальше упражнения. Между занятиями оставь пустую строку. Если дата известна, укажи её перед названием, например «Сегодня · Ноги».")
            OutlinedTextField(
                text, {
                    text = it
                    error = null
                }, Modifier.fillMaxWidth(), enabled = enabled,
                label = { Text("Текст программы") }, minLines = 4, maxLines = 7,
                shape = RoundedCornerShape(12.dp),
            )
            error?.let { StatusMessage(it, error = true) }
            PrimaryAction("Добавить в черновик", enabled && text.isNotBlank()) {
                when (val parsed = parseProgramText(text, calendar)) {
                    is ProgramTextImport.Invalid -> error = parsed.message
                    is ProgramTextImport.Ready -> {
                        when (draft.appendImported(parsed.lessons)) {
                            ProgramImportResult.Added -> {
                                focus.clearFocus()
                                text = ""
                                error = null
                                expanded = false
                                imported = true
                                onImported()
                            }
                            ProgramImportResult.Occupied -> error =
                                "Дата уже занята. Измени даты в тексте и повтори."
                            ProgramImportResult.LessonLimit -> error = "В программе помещается до $programLessonLimit занятий."
                        }
                    }
                }
            }
            TextButton(onClick = {
                focus.clearFocus()
                expanded = false
            }) { Text("Свернуть") }
        }
    } else {
        OutlinedButton(onClick = { expanded = true }, modifier = Modifier.fillMaxWidth(), enabled = enabled) {
            Text("Вставить программу")
        }
        if (imported) MutedText("Проверь занятия и выбери недостающие даты.")
    }
}
