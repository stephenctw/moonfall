import { useEffect, useRef, useState } from "react";
import { usePlayerName } from "../../infrastructure/networking/players";
import { reply, type Line } from "./discussion";
import type { Snapshot } from "./bots";

export function useDiscussion(snapshot?: Snapshot) {
  const name = (p: string) => snapshot?.names[p] ?? p;
  const [messages, log] = useState<Line[]>([]);
  const [finished, finish] = useState(0);
  const discussion = snapshot?.discussion;
  const game = snapshot?.game;
  const moderator = game?.moderator;
  const victim = game?.victim;
  const phase = game?.phase;
  const round = game?.round;
  useEffect(() => {
    if (!moderator) return;
    let text = "";
    if (phase === "night" && (game?.capacity !== 9 || game.stage === "hunt"))
      text = "Night " + round + ". Send your orders in secret.";
    if (phase === "check")
      text = !victim
        ? "Everyone survived."
        : (game?.fallen?.includes(victim)
            ? game.fallen.map(name).join(" and ")
            : name(victim)) + " eliminated. Roles stay hidden.";
    if (phase === "closed")
      text =
        game?.result.status === "incomplete"
          ? "The match was interrupted. See the final report."
          : game?.result.status === "invalid"
            ? "Replay caught a false announcement. Check the evidence below."
            : "The audit is complete. All roles are public.";
    if (text)
      log((old) => [
        ...old,
        { actor: phase === "closed" ? "" : moderator, text },
      ]);
  }, [phase, round, moderator, victim, game?.result.status]);
  useEffect(() => {
    if (!discussion) return;
    log((old) => [
      ...old,
      {
        actor: "",
        text: game?.revotes
          ? "Revote " +
            game.revotes +
            " · " +
            game.candidates.map(name).join(" or ")
          : "Day " + round + " · Who is the wolf?",
      },
    ]);
    const timers = discussion.lines.map((line, i) =>
      setTimeout(() => log((old) => [...old, line]), i * 1300 + 300),
    );
    const end = setTimeout(
      () => finish(discussion.turn),
      discussion.lines.length * 1300 + 500,
    );
    return () => {
      timers.forEach(clearTimeout);
      clearTimeout(end);
    };
  }, [discussion]);
  return {
    messages,
    talking: !!discussion && finished !== discussion.turn,
    send: (line: Line) => {
      const answer =
        phase === "vote" &&
        discussion &&
        reply(line.text, discussion.choices, name);
      if (
        answer &&
        discussion &&
        game &&
        game.pending.includes(answer.actor) &&
        game.candidates.includes(line.actor) &&
        messages.some(
          (m) =>
            m.actor === line.actor &&
            reply(m.text, discussion.choices, name)?.actor === answer.actor,
        )
      ) {
        discussion.choices[answer.actor] = line.actor;
        answer.text =
          name(line.actor) +
          ", you keep pointing at me. Why? Now I suspect you.";
      }
      log((old) => [...old, line, ...(answer ? [answer] : [])].slice(-100));
    },
  };
}

export function DemoChat({
  chat,
  who,
  moderator,
}: {
  chat: ReturnType<typeof useDiscussion>;
  who?: string;
  moderator: string;
}) {
  const name = usePlayerName();
  const feed = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [chat.messages]);
  return (
    <article className="chat demo-chat">
      <div className="bar">
        <h2>Village chat</h2>
        <small>{chat.talking ? "Discussing…" : "Local chat"}</small>
      </div>
      <div
        className="discussion"
        role="log"
        aria-label="Village discussion"
        ref={feed}
      >
        {chat.messages.length === 0 && <p>The village is gathering…</p>}
        {chat.messages.map((line, i) =>
          line.actor ? (
            <p key={i}>
              <b>
                {name(line.actor)}
                {line.actor === moderator ? " · Moderator" : ""}
              </b>{" "}
              {line.text}
            </p>
          ) : (
            <small key={i}>{line.text}</small>
          ),
        )}
      </div>
      {who && (
        <form
          key={who}
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const text = String(new FormData(form).get("message") ?? "").trim();
            if (!text) return;
            chat.send({ actor: who, text });
            form.reset();
          }}
        >
          <input
            name="message"
            aria-label="Chat message"
            maxLength={240}
            placeholder={"Speak as " + name(who)}
          />
          <button>Send</button>
        </form>
      )}
    </article>
  );
}
