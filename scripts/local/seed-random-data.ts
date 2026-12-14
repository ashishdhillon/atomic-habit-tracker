import "dotenv/config";

import { hashPassword } from "../../lib/auth/password";
import { db } from "../../lib/db/client";
import { FormationDecision } from "../../lib/generated/prisma/enums";
import { MAX_ACTIVE_HABITS } from "../../features/habits/model/habit-cap";

const users = Number(process.env.ATOMICLY_RANDOM_USERS ?? "3");
const habitsPerUser = Number(process.env.ATOMICLY_RANDOM_HABITS ?? "5");
const days = Number(process.env.ATOMICLY_RANDOM_DAYS ?? "30");

const habitNames = [
  "Morning walk",
  "Read ten pages",
  "Plan tomorrow",
  "Drink water",
  "Stretch",
  "Inbox zero",
  "Meditate",
  "Practice coding",
  "Cook at home",
  "Evening review",
];

const identities = [
  "I am someone who keeps promises to myself.",
  "I am a consistent learner.",
  "I am the kind of person who designs my environment.",
  "I am someone who shows up even on busy days.",
];

function dateKey(offset: number) {
  const date = new Date();
  date.setDate(date.getDate() - offset);
  return date.toISOString().slice(0, 10);
}

function pick<T>(items: T[], index: number) {
  return items[index % items.length];
}

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to generate random data in production.");
  }

  const passwordHash = await hashPassword("Atomicly1!");

  for (let userIndex = 1; userIndex <= users; userIndex += 1) {
    const email = `demo${userIndex}@atomicly.local`;

    await db.user.deleteMany({ where: { email } });

    const user = await db.user.create({
      data: {
        email,
        name: `Demo User ${userIndex}`,
        passwordHash,
        preferences: {
          create: {
            timezone: "UTC",
            accentHue: 35 + userIndex * 18,
            onboardingSeen: true,
          },
        },
        identityProfile: {
          create: {
            statement: pick(identities, userIndex),
            values: ["Consistency", "Focus", "Health"].slice(0, 1 + (userIndex % 3)),
          },
        },
      },
    });

    const habits = [];
    for (let habitIndex = 1; habitIndex <= habitsPerUser; habitIndex += 1) {
      const name = pick(habitNames, habitIndex + userIndex);
      const habit = await db.habit.create({
        data: {
          userId: user.id,
          name,
          emoji: ["*", "+", "#", ">"][habitIndex % 4],
          identity: pick(identities, habitIndex),
          cue: "After breakfast",
          craving: "Feel clear and in control",
          response: name.toLowerCase(),
          reward: "Mark the day as a win",
          loopCue: "Kitchen counter",
          loopCraving: "A lighter day",
          loopResponse: name.toLowerCase(),
          loopReward: "Coffee after completion",
          twoMin: `Do the smallest version of ${name.toLowerCase()}`,
          environment: "Keep the tool visible the night before",
          schedule: habitIndex % 2 === 0 ? "Weekdays" : "Daily",
          time: habitIndex % 3 === 0 ? "Evening" : "Morning",
          sortOrder: habitIndex,
          notes: {
            create: {
              userId: user.id,
              body: `Remember why ${name.toLowerCase()} matters.`,
            },
          },
          contract: {
            create: {
              userId: user.id,
              terms: `Complete ${name.toLowerCase()} at least 4 times this week.`,
              partners: ["Accountability partner"],
            },
          },
        },
      });
      habits.push(habit);
    }

    // Link a deterministic subset of habits into 1-2 chains so demo data
    // includes habit stacks alongside solo habits. Subsets never overlap so
    // we never violate the stackNextId @unique constraint.
    {
      const stackable = habits.slice();
      const used = new Set<string>();
      const chainCount = stackable.length >= 4 ? 2 : stackable.length >= 2 ? 1 : 0;
      let cursor = userIndex;
      for (let c = 0; c < chainCount; c += 1) {
        const remaining = stackable.filter((h) => !used.has(h.id));
        if (remaining.length < 2) break;
        const maxLen = Math.min(4, remaining.length);
        const chainLen = 2 + (cursor % Math.max(1, maxLen - 1));
        const chain: typeof stackable = [];
        for (let i = 0; i < chainLen; i += 1) {
          const pickIndex = (cursor + i * 3) % remaining.length;
          const candidate = remaining[pickIndex];
          if (used.has(candidate.id) || chain.find((h) => h.id === candidate.id)) {
            const fallback = remaining.find((h) => !used.has(h.id) && !chain.find((m) => m.id === h.id));
            if (!fallback) break;
            chain.push(fallback);
          } else {
            chain.push(candidate);
          }
        }
        if (chain.length < 2) continue;
        for (let i = 0; i < chain.length - 1; i += 1) {
          await db.habit.update({
            where: { id: chain[i].id },
            data: { stackNextId: chain[i + 1].id },
          });
          used.add(chain[i].id);
        }
        used.add(chain[chain.length - 1].id);
        cursor += chain.length + 1;
      }
    }

    for (let day = 0; day < days; day += 1) {
      const key = dateKey(day);

      for (const [habitIndex, habit] of habits.entries()) {
        if ((day + habitIndex + userIndex) % 5 === 0) {
          continue;
        }

        await db.habitCheckIn.create({
          data: {
            userId: user.id,
            habitId: habit.id,
            dateKey: key,
            done: true,
            mood: 3 + ((day + habitIndex) % 3),
            journal: `Completed ${habit.name.toLowerCase()} on ${key}.`,
          },
        });
      }

      if (day % 3 === 0) {
        await db.journalEntry.create({
          data: {
            userId: user.id,
            dateKey: key,
            title: `Reflection for ${key}`,
            body: "Small wins compound when the system is easy to repeat.",
            mood: ["good", "focused", "steady"][day % 3],
            tags: ["demo", "reflection"],
          },
        });
      }

      if (day % 7 === 0) {
        await db.weeklyReview.create({
          data: {
            userId: user.id,
            weekStartKey: key,
            wentWell: "Kept the core habits visible.",
            smallestFix: "Prepare the environment earlier.",
            identityVote: "I showed up consistently.",
            identities: [...new Set(habits.slice(0, 2).map((habit) => habit.identity))],
          },
        });
      }
    }

    for (let lessonId = 1; lessonId <= Math.min(24, days); lessonId += 1) {
      if (lessonId % 2 === userIndex % 2) {
        await db.lessonProgress.create({
          data: {
            userId: user.id,
            lessonId,
          },
        });
      }
    }

    if (habits[0]) {
      await db.formationVerdict.create({
        data: {
          userId: user.id,
          habitId: habits[0].id,
          score: 82 + userIndex,
          reflection: "The habit is stable enough to keep practicing.",
          decision: FormationDecision.keep_practicing,
        },
      });
    }

    // Reflect the active-habit cap (see features/habits/model/habit-cap.ts): a user may keep at
    // most MAX_ACTIVE_HABITS *active* habits — ones that are not archived and
    // carry no `formed` formation verdict. So the seeded demo matches the
    // product rule, induct any surplus active habits into the Hall of Fame with
    // a `formed` verdict — exactly how the app frees a slot. Inducted habits
    // stay fully trackable, so their check-in history and streaks are kept.
    {
      const formedHabitIds = new Set(
        (
          await db.formationVerdict.findMany({
            where: { userId: user.id, decision: FormationDecision.formed },
            select: { habitId: true },
          })
        ).map((verdict) => verdict.habitId),
      );
      const activeHabits = habits.filter(
        (habit) => !habit.archivedAt && !formedHabitIds.has(habit.id),
      );
      for (const habit of activeHabits.slice(MAX_ACTIVE_HABITS)) {
        await db.formationVerdict.upsert({
          where: { habitId: habit.id },
          update: { decision: FormationDecision.formed },
          create: {
            userId: user.id,
            habitId: habit.id,
            score: 88,
            reflection: "Inducted into the Hall of Fame — this habit is formed.",
            decision: FormationDecision.formed,
          },
        });
      }
    }

    // Sample todos (see features/todos): one of each kind the /todos page
    // shows — a favourite, an overdue one, a weekly recurring one, a done one
    // linked to a habit, and one allocated to next week. Well under the caps
    // (50 open, 10 recurring). dateKey(n) is n days ago; a negative n is ahead.
    {
      const nextMonday = new Date();
      nextMonday.setUTCDate(nextMonday.getUTCDate() + ((8 - nextMonday.getUTCDay()) % 7 || 7));
      const nextWeekOf = nextMonday.toISOString().slice(0, 10);
      const firstHabit = habits[0];
      const sampleTodos = [
        { title: "Book the dentist", favorite: true, dueDate: dateKey(-2) },
        { title: "Renew the library card", dueDate: dateKey(3), identities: [pick(identities, 1)] },
        {
          title: "Water the plants",
          dueDate: dateKey(-1),
          recurrence: { kind: "weekly", weekdays: [6] },
          estimateMinutes: 10,
        },
        {
          title: "Buy running shoes",
          status: "done",
          completedOn: dateKey(1),
          habitIds: firstHabit ? [firstHabit.id] : [],
          identities: firstHabit ? [firstHabit.identity] : [],
        },
        { title: "Sort out the garage", status: "doing", weekOf: nextWeekOf, estimateMinutes: 90 },
      ];
      for (const [position, todo] of sampleTodos.entries()) {
        const { habitIds = [], ...fields } = todo;
        await db.todo.create({
          data: {
            userId: user.id,
            position,
            ...fields,
            habits: { create: habitIds.map((habitId) => ({ habitId })) },
          },
        });
      }
    }
    console.log(`Demo user ready: ${email} / Atomicly1!`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
