import type { Game } from "./model";

export type Line = { actor: string; text: string };
export type Discussion = {
  turn: number;
  lines: Line[];
  choices: Record<string, string>;
};

// Keep private keys, roles and night orders outside the conversation planner.
type PublicBallot = Pick<
  Game,
  "alive" | "candidates" | "turn" | "revotes" | "victim"
>;
export function discuss(
  ballot: PublicBallot,
  humans: string[],
  previous: Record<string, string>,
  name: (actor: string) => string,
  random = Math.random,
): Discussion {
  const { alive, candidates, turn, revotes, victim } = ballot;
  const bots = alive.filter((p) => !humans.includes(p));
  const lines: Line[] = [];
  const choices: Record<string, string> = {};
  const pick = (items: string[]) => items[Math.floor(random() * items.length)];
  // Start with an accusation another bot can answer when possible.
  const first =
    bots.find((p) => candidates.some((q) => q !== p && bots.includes(q))) ??
    bots[0];
  if (!first) return { turn, lines, choices };
  const eligible = (p: string) => candidates.filter((q) => q !== p);
  const rivals = eligible(first).filter((p) => bots.includes(p));
  const suspect = pick(rivals.length ? rivals : eligible(first));
  const speakers = [
    first,
    ...bots.filter((p) => p === suspect),
    ...bots.filter((p) => p !== first && p !== suspect),
  ];
  for (const [i, p] of speakers.entries()) {
    const allowed = eligible(p);
    const old = previous[p];
    const accuser = allowed.find((q) => previous[q] === p);
    const target =
      i === 0
        ? suspect
        : (accuser ?? (allowed.includes(old) ? old : pick(allowed)));
    choices[p] = target;
    const label = name(target);
    let text: string;
    if (revotes) {
      if (old === target)
        text = "I still suspect " + label + ". My vote stays there.";
      else if (accuser === target)
        text =
          label +
          " voted for me last time. Why? I'm voting for " +
          label +
          " now.";
      else if (old && !candidates.includes(old))
        text =
          name(old) +
          " is off the ballot. Of those left, I'd vote for " +
          label +
          ".";
      else text = "That split helped the wolf. I'm switching to " + label + ".";
    } else if (!victim) {
      text = "Nobody fell. I still want " + label + " to explain their vote.";
    } else if (accuser === target) {
      text =
        label + " accused me yesterday. Are they trying to finish the job?";
    } else if (old === target) {
      text =
        "I called out " + label + " yesterday and nothing has changed my mind.";
    } else if (i === 0) {
      text = pick([
        name(victim) +
          " is gone. Who benefits from that? My guess is " +
          label +
          ".",
        "We lost " +
          name(victim) +
          " last night. I think " +
          label +
          " could be the wolf. Anyone else?",
      ]);
    } else if (p === suspect) {
      text =
        target === first
          ? "Me? " +
            label +
            ", pointing fingers first is a good way to hide. You have my vote."
          : "I didn't hunt " +
            name(victim) +
            ". I'd look at " +
            label +
            " instead.";
    } else if (target === suspect) {
      text = "I'm with " + name(first) + ". Let's put " + label + " to a vote.";
    } else if (target === first) {
      text =
        "Why are we following " + label + " so quickly? That's my suspect.";
    } else {
      text =
        "The wolf could be letting us argue. My vote goes to " + label + ".";
    }
    lines.push({ actor: p, text });
  }
  return { turn, lines, choices };
}

// A named bot can defend itself without learning anything about other roles.
export function reply(
  text: string,
  choices: Discussion["choices"],
  name: (actor: string) => string,
): Line | undefined {
  const words = text.toLowerCase().split(/[^a-z]+/);
  const actor = Object.keys(choices).find((p) =>
    words.includes(name(p).toLowerCase()),
  );
  if (!actor) return;
  return {
    actor,
    text:
      "Why me? I’m voting for " +
      name(choices[actor]) +
      ". What makes you sure?",
  };
}
