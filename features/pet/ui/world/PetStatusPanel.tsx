import type { PetCareDay } from "@/lib/types";

import { WORLD_RESOURCES, type CareActionId, type EcosystemState, type PetView } from "../..";
import care from "./PetCare.module.css";
import { PetCareNeeds } from "./PetCareNeeds";
import styles from "./PetWorld.module.css";

/**
 * Sims-style readout under the world: today's supplies, each pet's traits,
 * life ambition, current activity and real care needs (with actions), plus a
 * feed of recent world events.
 */
export function PetStatusPanel({
  eco,
  pets,
  status,
  onCare,
}: {
  eco: EcosystemState;
  pets: ReadonlyMap<string, PetView>;
  status: PetCareDay;
  onCare: (petId: string, action: CareActionId) => void;
}) {
  return (
    <div className={styles.status}>
      <div className={care.supplies} aria-label="Today's world supplies">
        <dl>
          {WORLD_RESOURCES.map((resource) => (
            <div key={resource}>
              <dt>{resource}</dt>
              <dd>{status.pool[resource]}</dd>
            </div>
          ))}
        </dl>
        <span className={care.reset}>Allowances and supplies reset at midnight (your local day).</span>
      </div>
      {eco.agents.map((agent) => (
        <article key={agent.id} className={styles.statusCard} aria-label={`${agent.name} status`}>
          <header className={styles.statusHeader}>
            <strong>{agent.name}</strong>
            <span className={styles.activity}>{agent.action}</span>
          </header>
          <ul className={styles.traits} aria-label="Traits">
            {agent.personality.traits.map((t) => (
              <li key={t.id}>{t.label}</li>
            ))}
          </ul>
          <p className={styles.ambition}>
            Ambition: {agent.personality.ambition.label} ({agent.personality.ambition.goal}){" "}
            {agent.ambitionProgress}/{agent.personality.ambition.target}
          </p>
          {pets.get(agent.id) ? (
            <PetCareNeeds pet={pets.get(agent.id)!} fullness={agent.needs.hunger} status={status} onCare={onCare} />
          ) : null}
        </article>
      ))}
      {eco.log.length > 0 ? (
        <ul className={styles.log} aria-label="World events" aria-live="off">
          {eco.log.map((entry, i) => (
            <li key={`${i}-${entry}`}>{entry}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
