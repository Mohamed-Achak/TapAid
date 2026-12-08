package com.tapaid.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

private enum class MobileTab { BRACELET, INCIDENTS, PROFILE }

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme {
                TapAidMobileScreen()
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TapAidMobileScreen() {
    var activeTab by remember { mutableStateOf(MobileTab.BRACELET) }
    var wearer by remember { mutableStateOf(WearerProfile()) }
    var latestSample by remember { mutableStateOf<SensorSample?>(null) }
    var bleConnected by remember { mutableStateOf(false) }
    var incidents by remember { mutableStateOf<List<IncidentSummary>>(emptyList()) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("TapAid", fontWeight = FontWeight.ExtraBold) },
                actions = {
                    Text(
                        text = "${wearer.codeStatus.label} · ${if (bleConnected) "BLE Live" else "Standby"}",
                        style = MaterialTheme.typography.labelMedium,
                        modifier = Modifier.padding(end = 16.dp)
                    )
                }
            )
        },
        bottomBar = {
            NavigationBar {
                NavigationBarItem(
                    selected = activeTab == MobileTab.BRACELET,
                    onClick = { activeTab = MobileTab.BRACELET },
                    icon = {},
                    label = { Text("Bracelet") }
                )
                NavigationBarItem(
                    selected = activeTab == MobileTab.INCIDENTS,
                    onClick = { activeTab = MobileTab.INCIDENTS },
                    icon = {},
                    label = { Text("Incidents (${incidents.size})") }
                )
                NavigationBarItem(
                    selected = activeTab == MobileTab.PROFILE,
                    onClick = { activeTab = MobileTab.PROFILE },
                    icon = {},
                    label = { Text("Profile") }
                )
            }
        }
    ) { padding ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            when (activeTab) {
                MobileTab.BRACELET -> item {
                    Card(modifier = Modifier.fillMaxWidth()) {
                        Column(
                            modifier = Modifier.padding(16.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text("Bracelet & Sensor Link", style = MaterialTheme.typography.titleMedium)
                            Text(
                                text = latestSample?.let {
                                    "HR: ${it.bpm} BPM · SpO2: ${it.spo2}% · Motion: ${"%.2f".format(it.magG)} g"
                                } ?: "Awaiting live ESP32 BLE telemetry",
                                style = MaterialTheme.typography.bodyMedium
                            )
                        }
                    }
                }
                MobileTab.INCIDENTS -> item {
                    Card(modifier = Modifier.fillMaxWidth()) {
                        Column(
                            modifier = Modifier.padding(16.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text("Native AI Agent · ${wearer.codeStatus.label}", fontWeight = FontWeight.Bold)
                            Text(
                                text = if (incidents.isEmpty()) {
                                    "Awaiting confirmed bracelet alert. Decisions automatically enforce ${wearer.codeStatus.label} directives."
                                } else {
                                    incidents.first().criticalDecisionSummary ?: "AI triage complete."
                                }
                            )
                        }
                    }
                }
                MobileTab.PROFILE -> item {
                    Card(modifier = Modifier.fillMaxWidth()) {
                        Column(
                            modifier = Modifier.padding(16.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Text("Wearer Profile & Directives", style = MaterialTheme.typography.titleMedium)
                            OutlinedTextField(
                                value = wearer.fullName,
                                onValueChange = { wearer = wearer.copy(fullName = it) },
                                label = { Text("Wearer Full Name") },
                                modifier = Modifier.fillMaxWidth()
                            )
                            Text("Code Status", style = MaterialTheme.typography.labelLarge)
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                CodeStatus.entries.forEach { status ->
                                    FilterChip(
                                        selected = wearer.codeStatus == status,
                                        onClick = { wearer = wearer.copy(codeStatus = status) },
                                        label = { Text(status.label) }
                                    )
                                }
                            }
                            Text("Alert Language", style = MaterialTheme.typography.labelLarge)
                            Column {
                                WearerLanguage.entries.forEach { lang ->
                                    FilterChip(
                                        selected = wearer.language == lang,
                                        onClick = { wearer = wearer.copy(language = lang) },
                                        label = { Text(lang.displayName) }
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
