package tempo

import androidx.activity.compose.BackHandler
import androidx.compose.runtime.Composable

@Composable
internal actual fun TempoBackHandler(enabled: Boolean, action: () -> Unit) =
    BackHandler(enabled, action)
