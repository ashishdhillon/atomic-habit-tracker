import { NEEDS, type EcosystemState } from "../..";
import styles from "./PetWorld.module.css";

// World hunger mirrors the companion's Fullness (100 = full), so label it that way.
const needLabel = (need: string) => (need === "hunger" ? "fullness" : need);

/**
 * Sims-style readout under the world: each pet's traits, life ambition,
 * current activity and need bars, plus a feed of recent world events.
 */
export function PetStatusPanel({ eco }: { eco: EcosystemState }) {
  return (
    <div className={styles.status}>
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
          <dl className={styles.needs}>
            {NEEDS.map((need) => (
              <div key={need} className={styles.need}>
                <dt>{needLabel(need)}</dt>
                <dd>
                  <meter aria-label={needLabel(need)} min={0} max={100} low={30} high={70} optimum={100} value={Math.round(agent.needs[need])} />
                </dd>
              </div>
            ))}
          </dl>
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
