package com.tapaid.app

import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.sqrt

enum class CodeStatus(val label: String) {
    FULL_CODE("Full Code"),
    DNR("DNR"),
    COMFORT_CARE("Comfort Care")
}

enum class WearerLanguage(val code: String, val displayName: String) {
    EN("en", "English"),
    FR("fr", "French"),
    ARY("ary", "Moroccan Darija"),
    AR("ar", "Arabic")
}

enum class AlertType { FALL, HR_HIGH, HR_LOW, HR_IRREGULAR, SOS }

data class EmergencyContact(
    val id: String,
    val priority: Int,
    val name: String,
    val relation: String,
    val phone: String,
    val channel: String
)

data class SensorSample(
    val timestampMs: Long,
    val ax: Float,
    val ay: Float,
    val az: Float,
    val magG: Float,
    val bpm: Int,
    val spo2: Int,
    val hrvMs: Int,
    val batteryPct: Int,
    val sosPressed: Boolean,
    val cancelPressed: Boolean,
    val wearingDetected: Boolean,
    val sim800lOnline: Boolean,
    val gsmRssi: Int,
    val cellTowerId: Int
)

data class WearerProfile(
    val fullName: String = "",
    val deviceId: String = "TapAid-ESP32",
    val homeAddress: String = "",
    val city: String = "",
    val language: WearerLanguage = WearerLanguage.EN,
    val codeStatus: CodeStatus = CodeStatus.FULL_CODE,
    val medicalConditions: String = "",
    val medicalDirectiveNote: String = "",
    val emergencyNumbers: String = "",
    val contacts: List<EmergencyContact> = emptyList(),
    val configVersion: Int = 1
)

data class AgentActionRecord(
    val id: String,
    val toolName: String,
    val status: String,
    val targetLabel: String,
    val directiveSummary: String
)

data class IncidentSummary(
    val id: String,
    val alertType: AlertType,
    val status: String,
    val bpmAtAlert: Int,
    val spo2AtAlert: Int,
    val peakImpactG: Float,
    val codeStatusAtAlert: CodeStatus,
    val criticalDecisionSummary: String?,
    val actions: List<AgentActionRecord> = emptyList()
)

object TapAidBlePacketDecoder {
    private const val PACKET_BYTES = 16

    fun decode(bytes: ByteArray, nowMs: Long = System.currentTimeMillis()): SensorSample {
        require(bytes.size >= PACKET_BYTES) {
            "Expected $PACKET_BYTES-byte TapAid BLE frame, got ${bytes.size}"
        }
        val buf = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
        val ax = buf.getShort(0) / 1000f
        val ay = buf.getShort(2) / 1000f
        val az = buf.getShort(4) / 1000f
        val magG = sqrt(ax * ax + ay * ay + az * az)
        val bpm = buf.get(6).toInt() and 0xFF
        val spo2 = buf.get(7).toInt() and 0xFF
        val hrvMs = buf.getShort(8).toInt() and 0xFFFF
        val batteryPct = buf.get(10).toInt() and 0xFF
        val flags = buf.get(11).toInt() and 0xFF
        val gsmRssi = buf.getShort(12).toInt()
        val cellTowerId = buf.getShort(14).toInt() and 0xFFFF

        return SensorSample(
            timestampMs = nowMs,
            ax = ax,
            ay = ay,
            az = az,
            magG = magG,
            bpm = bpm,
            spo2 = spo2,
            hrvMs = hrvMs,
            batteryPct = batteryPct,
            sosPressed = (flags and 0x01) != 0,
            cancelPressed = (flags and 0x02) != 0,
            wearingDetected = (flags and 0x04) != 0,
            sim800lOnline = (flags and 0x08) != 0,
            gsmRssi = gsmRssi,
            cellTowerId = cellTowerId
        )
    }
}
