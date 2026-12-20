package tempo

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import kotlinx.datetime.DateTimeUnit
import kotlinx.datetime.LocalDate
import kotlinx.datetime.plus

private val monthNames = listOf("Январь", "Февраль", "Март", "Апрель", "Май", "Июнь",
    "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь")
private val weekdayNames = listOf("Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс")

@Composable
internal fun DatePickerDialog(
    title: String,
    first: LocalDate,
    last: LocalDate,
    initial: LocalDate?,
    markedDates: Set<LocalDate>,
    markerDescription: String,
    available: (LocalDate) -> Boolean,
    dismiss: () -> Unit,
    select: (LocalDate) -> Unit,
) {
    val start = (initial ?: first).coerceIn(first, last)
    var month by remember(start) { mutableStateOf(LocalDate(start.year, start.month, 1)) }
    val nextMonth = month.plus(1, DateTimeUnit.MONTH)
    val gridStart = weekStart(month)

    Dialog(onDismissRequest = dismiss) {
        Surface(shape = RoundedCornerShape(22.dp), color = MaterialTheme.colorScheme.surfaceContainerHigh) {
            Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(title, Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                    style = MaterialTheme.typography.titleLarge)
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween) {
                    TextButton(onClick = { month = month.plus(-1, DateTimeUnit.MONTH) },
                        enabled = month > first,
                        modifier = Modifier.semantics { contentDescription = "Предыдущий месяц" }) { Text("‹") }
                    Text("${monthNames[month.month.ordinal]} ${month.year}", style = MaterialTheme.typography.titleMedium)
                    TextButton(onClick = { month = nextMonth }, enabled = nextMonth <= last,
                        modifier = Modifier.semantics { contentDescription = "Следующий месяц" }) { Text("›") }
                }
                Row(Modifier.fillMaxWidth()) {
                    weekdayNames.forEach { label ->
                        Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                            Text(label, style = MaterialTheme.typography.labelMedium)
                        }
                    }
                }
                repeat(6) { week ->
                    val beginning = gridStart.plus(week * 7, DateTimeUnit.DAY)
                    if (beginning < nextMonth) Row(Modifier.fillMaxWidth()) {
                        repeat(7) { weekday ->
                            val day = beginning.plus(weekday, DateTimeUnit.DAY)
                            if (day.month != month.month) {
                                Box(Modifier.weight(1f))
                            } else {
                                val marked = day in markedDates
                                val hint = if (marked) ", $markerDescription" else ""
                                TextButton(
                                    onClick = { select(day) },
                                    modifier = Modifier.weight(1f).heightIn(min = 44.dp).semantics {
                                        contentDescription = "${formatDate(day.toString())} ${day.year}$hint"
                                    },
                                    enabled = day in first..last && available(day),
                                    contentPadding = PaddingValues(0.dp),
                                ) {
                                    Text(if (marked) "${day.day}·" else day.day.toString())
                                }
                            }
                        }
                    }
                }
                TextButton(onClick = dismiss, modifier = Modifier.align(Alignment.End)) { Text("Закрыть") }
            }
        }
    }
}
