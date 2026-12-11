import type { OrchestrationV2ThreadTokenUsage, ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

/** TCb: what a thread's turns used so far, or null when no turn has reported any. */
export const readThreadTokenUsage = Effect.fn("readThreadTokenUsage")(function* (
  threadId: ThreadId,
) {
  const sql = yield* SqlClient.SqlClient;
  const [row] = yield* sql<OrchestrationV2ThreadTokenUsage>`
    SELECT
      COALESCE(SUM(json_extract(payload_json, '$.turnTokenUsage.inputTokens')), 0) AS "inputTokens",
      COALESCE(SUM(json_extract(payload_json, '$.turnTokenUsage.cachedInputTokens')), 0)
        AS "cachedInputTokens",
      COALESCE(SUM(json_extract(payload_json, '$.turnTokenUsage.outputTokens')), 0)
        AS "outputTokens"
    FROM orchestration_v2_projection_provider_turns
    WHERE thread_id = ${threadId}
  `;
  return row === undefined || row.inputTokens + row.outputTokens === 0 ? null : row;
});
