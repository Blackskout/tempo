package tempo

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.jetbrains.compose.resources.Font
import tempo.resources.Res
import tempo.resources.manrope

private val lime = Color(0xFFC0FA57)
private val ink = Color(0xFF101114)
private val accentInk = Color(0xFF253317)
private val text = Color(0xFFF2F4EE)
private val muted = Color(0xFFB7BAC2)
private val colors = darkColorScheme(
    primary = lime,
    onPrimary = Color(0xFF19270D),
    primaryContainer = accentInk,
    onPrimaryContainer = lime,
    secondary = Color(0xFFC6D3B7),
    onSecondary = Color(0xFF242C20),
    secondaryContainer = Color(0xFF2C3428),
    onSecondaryContainer = Color(0xFFDEE8D6),
    background = ink,
    onBackground = text,
    surface = ink,
    onSurface = text,
    surfaceContainer = Color(0xFF191B20),
    surfaceContainerHigh = Color(0xFF24262C),
    surfaceVariant = Color(0xFF24262C),
    onSurfaceVariant = muted,
    outline = Color(0xFF6D707A),
    outlineVariant = Color(0xFF373A43),
    error = Color(0xFFFFB4AB),
    errorContainer = Color(0xFF38201F),
    onErrorContainer = Color(0xFFFFDAD6),
)

@OptIn(ExperimentalTextApi::class)
@Composable
internal fun TempoTheme(content: @Composable () -> Unit) {
    val font = FontFamily(
        Font(Res.font.manrope, FontWeight.Normal, variationSettings = FontVariation.Settings(FontVariation.weight(500))),
        Font(Res.font.manrope, FontWeight.Medium, variationSettings = FontVariation.Settings(FontVariation.weight(600))),
        Font(Res.font.manrope, FontWeight.Bold, variationSettings = FontVariation.Settings(FontVariation.weight(800))),
    )
    val default = Typography()
    MaterialTheme(
        colorScheme = colors,
        typography = default.copy(
            displaySmall = default.displaySmall.copy(fontFamily = font, fontWeight = FontWeight.Bold, letterSpacing = (-1).sp),
            headlineMedium = default.headlineMedium.copy(fontFamily = font, fontWeight = FontWeight.Bold, letterSpacing = (-0.6).sp),
            titleLarge = default.titleLarge.copy(fontFamily = font, fontWeight = FontWeight.Bold),
            titleMedium = default.titleMedium.copy(fontFamily = font, fontWeight = FontWeight.Bold),
            bodyLarge = default.bodyLarge.copy(fontFamily = font),
            bodyMedium = default.bodyMedium.copy(fontFamily = font),
            bodySmall = default.bodySmall.copy(fontFamily = font),
            labelLarge = default.labelLarge.copy(fontFamily = font, fontWeight = FontWeight.Bold),
            labelMedium = default.labelMedium.copy(fontFamily = font, fontWeight = FontWeight.Bold),
        ),
        content = content,
    )
}

@Composable
internal fun TempoBrand() {
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
        Surface(color = lime, contentColor = ink, shape = RoundedCornerShape(8.dp)) {
            Box(Modifier.size(32.dp), contentAlignment = Alignment.Center) {
                val color = LocalContentColor.current
                Canvas(Modifier.size(19.dp)) {
                    drawPath(Path().apply {
                        moveTo(size.width * .17f, size.height * .83f)
                        lineTo(size.width * .35f, size.height * .18f)
                        lineTo(size.width * .85f, size.height * .18f)
                        lineTo(size.width * .67f, size.height * .83f)
                    }, color, style = Stroke(size.width * .18f, join = StrokeJoin.Miter))
                }
            }
        }
        Text("ТЕМП", style = MaterialTheme.typography.titleLarge, fontStyle = FontStyle.Italic, fontWeight = FontWeight.Bold)
    }
}

@Composable
internal fun PageTitle(title: String, subtitle: String? = null, prominent: Boolean = false) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(title, Modifier.semantics { heading() },
            style = if (prominent) MaterialTheme.typography.displaySmall else MaterialTheme.typography.headlineMedium)
        subtitle?.let { MutedText(it) }
    }
}

@Composable
internal fun MutedText(value: String) {
    Text(value, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
internal fun PrimaryAction(label: String, enabled: Boolean, onClick: () -> Unit) {
    Button(onClick, modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp), enabled = enabled,
        shape = RoundedCornerShape(14.dp)) { Text(label) }
}

@Composable
internal fun StatusMessage(value: String, error: Boolean = false) {
    val palette = MaterialTheme.colorScheme
    Surface(
        modifier = Modifier.fillMaxWidth(),
        color = if (error) palette.errorContainer else palette.primaryContainer,
        contentColor = if (error) palette.onErrorContainer else palette.onPrimaryContainer,
        shape = RoundedCornerShape(12.dp),
    ) {
        Text(value, Modifier.padding(horizontal = 14.dp, vertical = 12.dp), style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
internal fun PasswordVisibilityIcon(visible: Boolean) {
    val label = if (visible) "Скрыть пароль" else "Показать пароль"
    val color = LocalContentColor.current
    Canvas(Modifier.size(24.dp).semantics { contentDescription = label }) {
        val unit = size.width / 24f
        val stroke = Stroke(width = 1.65f * unit, cap = StrokeCap.Round, join = StrokeJoin.Round)
        val eye = Path().apply {
            moveTo(2f * unit, 12f * unit)
            cubicTo(7f * unit, 4f * unit, 17f * unit, 4f * unit, 22f * unit, 12f * unit)
            cubicTo(17f * unit, 20f * unit, 7f * unit, 20f * unit, 2f * unit, 12f * unit)
            close()
        }
        drawPath(eye, color, style = stroke)
        drawCircle(color, 2.5f * unit, style = stroke)
        if (visible) {
            val start = Offset(4f * unit, 4f * unit)
            val end = Offset(20f * unit, 20f * unit)
            drawLine(color, start, end, strokeWidth = stroke.width, cap = StrokeCap.Round)
        }
    }
}

@Composable
internal fun Panel(
    highlighted: Boolean = false,
    content: @Composable ColumnScope.() -> Unit,
) {
    val palette = MaterialTheme.colorScheme
    Surface(
        Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(18.dp),
        color = if (highlighted) Color(0xFF1B2218) else palette.surfaceContainer,
        border = BorderStroke(1.dp, if (highlighted) Color(0xFF455935) else palette.outlineVariant),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp), content = content)
    }
}

internal enum class TempoTab(val title: String) {
    Program("Программа"), Report("Отчёт"), Clients("Клиенты"), Queue("Отчёты")
}

@Composable
internal fun TempoNavigation(coach: Boolean, selected: TempoTab, count: Int, onSelect: (TempoTab) -> Unit) {
    val tabs = if (coach) listOf(TempoTab.Clients, TempoTab.Queue) else listOf(TempoTab.Program, TempoTab.Report)
    val palette = MaterialTheme.colorScheme
    NavigationBar(containerColor = palette.surfaceContainer, windowInsets = androidx.compose.foundation.layout.WindowInsets(0, 0, 0, 0)) {
        tabs.forEach { tab ->
            NavigationBarItem(
                selected = tab == selected,
                onClick = { onSelect(tab) },
                icon = { TempoIcon(tab) },
                label = { Text(if (tab == TempoTab.Queue && count > 0) "${tab.title} · $count" else tab.title) },
                colors = NavigationBarItemDefaults.colors(
                    selectedIconColor = palette.primary, selectedTextColor = palette.primary,
                    indicatorColor = palette.primaryContainer, unselectedIconColor = palette.onSurfaceVariant,
                    unselectedTextColor = palette.onSurfaceVariant,
                ),
            )
        }
    }
}

@Composable
private fun TempoIcon(tab: TempoTab) {
    val color = LocalContentColor.current
    Canvas(Modifier.size(22.dp)) {
        val scale = size.width / 24f
        val stroke = scale * 1.65f
        fun p(x: Float, y: Float) = Offset(x * scale, y * scale)
        fun line(x: Float, y: Float, toX: Float, toY: Float) {
            drawLine(color, p(x, y), p(toX, toY), stroke, cap = StrokeCap.Round)
        }
        when (tab) {
            TempoTab.Program -> {
                line(7f, 6f, 21f, 6f)
                line(7f, 12f, 21f, 12f)
                line(7f, 18f, 21f, 18f)
                for (y in listOf(6f, 12f, 18f)) drawCircle(color, scale * 1.15f, p(3f, y))
            }
            TempoTab.Clients -> {
                drawCircle(color, 3.5f * scale, p(12f, 7f), style = Stroke(stroke))
                drawPath(Path().apply {
                    moveTo(5f * scale, 20f * scale)
                    cubicTo(5f * scale, 12.5f * scale, 19f * scale, 12.5f * scale, 19f * scale, 20f * scale)
                }, color, style = Stroke(stroke, cap = StrokeCap.Round))
            }
            TempoTab.Report, TempoTab.Queue -> {
                drawPath(Path().apply {
                    moveTo(6f * scale, 3f * scale)
                    lineTo(14f * scale, 3f * scale)
                    lineTo(19f * scale, 8f * scale)
                    lineTo(19f * scale, 21f * scale)
                    lineTo(5f * scale, 21f * scale)
                    lineTo(5f * scale, 4f * scale)
                    close()
                }, color, style = Stroke(stroke, join = StrokeJoin.Round))
                line(9f, 12f, 15f, 12f)
                line(9f, 16f, 15f, 16f)
            }
        }
    }
}
