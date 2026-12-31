package tempo

import androidx.compose.runtime.Composable

@Composable
internal expect fun TempoBackHandler(enabled: Boolean, action: () -> Unit)
