package it.attendance100.mybicocca.codegen.telemetry

/** A small catalog covering what the emitters handle: per-platform entries, closed and open attributes, vitals, keywords. */
internal object SampleCatalog {
    val json = """
        {
          "version": 1,
          "attributes": {
            "outcome": { "description": "How a journey ended.", "values": ["ok", "not_found", "default"] },
            "career_pick": { "description": "Whether signing in ended at the career picker because the account has more than one open career, which takes a while.", "values": ["yes", "no"] },
            "screen": { "description": "A screen's fixed name.", "pattern": "^[a-z][a-z0-9_]{0,39}$" },
            "feature": { "description": "What a web query loads.", "pattern": "^[a-z][A-Za-z0-9_.]{0,59}$" }
          },
          "journeys": {
            "sign_in": { "description": "From submitting the credentials to the account being saved.", "attributes": ["outcome", "career_pick"], "platforms": ["android", "ios", "web"] },
            "request": { "description": "One HTTP request a native app makes.", "attributes": ["outcome"], "platforms": ["android", "ios"] },
            "data_load": { "description": "One query loading on the web.", "attributes": ["feature", "outcome"], "platforms": ["web"] }
          },
          "events": {
            "screen_view": { "description": "A screen was opened.", "attributes": ["screen"], "platforms": ["android", "ios", "web"] }
          },
          "vitals": {
            "description": "Core Web Vitals, in milliseconds except cls.",
            "names": ["lcp", "cls"],
            "attributes": ["screen"],
            "platforms": ["web"]
          },
          "limits": { "maxDurationMs": 600000, "maxEventsPerBatch": 50, "maxBatchBytes": 32768, "maxStackChars": 600 }
        }
    """.trimIndent()

    val catalog: TelemetryCatalog get() = TelemetryCatalog.parse(json)
}
