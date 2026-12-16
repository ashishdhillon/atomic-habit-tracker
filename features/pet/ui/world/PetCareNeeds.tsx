import { HelpTip } from "@/components/HelpTip";
import type { PetCareDay } from "@/lib/types";

import { CARE_FULL_AT, CARE_NEEDS, NEED_GUIDANCE, actionForNeed, careAction, displayCare, isNeglected, usesLeft, type CareActionId, type PetView } from "../..";
import styles from "./PetCare.module.css";

/** Why an action can't be used right now, or null when it can. */
function blockedReason(pet: PetView, status: PetCareDay, action: CareActionId, value: number): string | null {
  const spec = careAction(action);
  if (!pet.vitals.isAlive) return "Passed away";
  if (usesLeft(status, pet.id, action) <= 0) return "Done for today";
  if (value >= CARE_FULL_AT) return "Not needed";
  if (spec.resource && status.pool[spec.resource] <= 0) return `No ${spec.resource} left`;
  return null;
}

/**
 * The real care needs of one pet: a meter per need, plain guidance, and the
 * action that restores it with today's remaining allowance.
 */
export function PetCareNeeds({
  pet,
  fullness,
  status,
  onCare,
}: {
  pet: PetView;
  /** The companion's Fullness (hunger), restored by Feed. */
  fullness: number;
  status: PetCareDay;
  onCare: (petId: string, action: CareActionId) => void;
}) {
  const care = pet.care;
  const neglected = care ? CARE_NEEDS.filter((need) => isNeglected(need, care[need])) : [];

  return (
    <div className={styles.care}>
      <ul className={styles.needs} aria-label={`${pet.name}'s needs`}>
        <li className={styles.need}>
          <span className={styles.label}>
            fullness <HelpTip label="How do I fill Fullness?">{NEED_GUIDANCE.hunger}</HelpTip>
          </span>
          <meter aria-label="fullness" min={0} max={100} low={30} high={70} optimum={100} value={Math.round(fullness)} />
          <span className={styles.hint}>Use Feed</span>
        </li>
        {CARE_NEEDS.map((need) => {
          const action = actionForNeed(need);
          const value = care ? displayCare(care[need]) : 0;
          const left = usesLeft(status, pet.id, action.id);
          const blocked = care ? blockedReason(pet, status, action.id, value) : "Unavailable";
          return (
            <li key={need} className={styles.need}>
              <span className={styles.label}>
                {need} <HelpTip label={`How do I help ${need}?`}>{NEED_GUIDANCE[need]}</HelpTip>
              </span>
              <meter aria-label={need} min={0} max={100} low={30} high={70} optimum={100} value={value} />
              <button
                type="button"
                className={styles.action}
                disabled={blocked !== null}
                aria-label={`${action.label} ${pet.name}, ${left} left today${blocked ? ` (${blocked})` : ""}`}
                title={blocked ?? undefined}
                onClick={() => onCare(pet.id, action.id)}
              >
                {action.label} <span className={styles.left}>{left} left</span>
              </button>
            </li>
          );
        })}
      </ul>
      {neglected.length > 0 && pet.vitals.isAlive ? (
        <p className={styles.warning} role="status">
          {pet.name} is neglected ({neglected.join(", ")}) and losing health. A pet whose health reaches zero dies for good.
        </p>
      ) : null}
    </div>
  );
}
