import { busyError, handleApiError, jsonError, jsonOk, readJson, withApiUser } from "@/lib/api/http";
import { formationVerdictSchema } from "@/features/habits/contracts";
import { logger } from "@/lib/logger";
import { listFormationVerdicts, saveFormationVerdict } from "@/features/habits/server";

const log = logger.child({ module: "api.v1.reflection.formation-verdicts" });

export const runtime = "nodejs";

export async function GET() {
  return withApiUser(async (userId) => {
    log.debug("GET /api/v1/reflection/formation-verdicts", { event: "api.reflection.formationVerdict.list", userId });
    return jsonOk({ verdicts: await listFormationVerdicts(userId) });
  });
}

export async function POST(request: Request) {
  return withApiUser(async (userId) => {
    log.debug("POST /api/v1/reflection/formation-verdicts", { event: "api.reflection.formationVerdict.create", userId });
    const input = formationVerdictSchema.parse(await readJson(request));
    const verdict = await saveFormationVerdict(userId, {
      ...input,
      reviewedAt: input.reviewedAt ?? new Date().toISOString(),
    });

    if (!verdict) {
      return jsonError("not_found", "Habit was not found.", 404);
    }

    if ("ok" in verdict && verdict.reason === "busy") {
      return busyError();
    }

    if ("ok" in verdict) {
      log.info("POST /api/v1/reflection/formation-verdicts refused — active cap reached", { event: "api.reflection.formationVerdict.capped", userId });
      return jsonError("habit_cap_reached", "You can have at most 3 active habits at a time.", 409);
    }

    return jsonOk({ verdict }, { status: 201 });
  }, handleApiError);
}
