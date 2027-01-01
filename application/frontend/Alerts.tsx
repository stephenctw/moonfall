import { translate } from "./messages";
import { useChinese } from "./Language";
import { Icon } from "./Village";
import { useEffect, useRef, useState } from "react";
import type { Room } from "./model";
import { duration } from "./Deadline";

export function Alerts({
  room,
  now,
  open,
}: {
  open?: (room: string) => void;
  room?: Pick<Room, "deadline" | "id" | "turn" | "vote_opens">;
  now: number;
}) {
  const zh = useChinese();
  const [enabled, setEnabled] = useState(
    () => sessionStorage.getItem("moonfall-alerts") === "on",
  );
  const context = useRef<AudioContext | undefined>(undefined);
  const last = useRef("");
  const desktop = useRef<Notification | undefined>(undefined);
  useEffect(
    () => () => {
      desktop.current?.close();
    },
    [room?.id, room?.turn, enabled],
  );
  useEffect(
    () => () => {
      void context.current?.close();
    },
    [],
  );
  useEffect(() => {
    if (!enabled || !("AudioContext" in window)) return;
    const resume = () => {
      context.current ??= new AudioContext();
      void context.current.resume();
    };
    window.addEventListener("pointerdown", resume, { once: true });
    return () => window.removeEventListener("pointerdown", resume);
  }, [enabled]);
  function toggle() {
    if (!enabled) {
      if ("AudioContext" in window) {
        context.current ??= new AudioContext();
        void context.current.resume();
      }
      if ("Notification" in window && Notification.permission === "default")
        void Notification.requestPermission()
          .then(() => {
            last.current = "";
          })
          .catch(() => {});
    }
    last.current = "";
    sessionStorage.setItem("moonfall-alerts", enabled ? "off" : "on");
    setEnabled(!enabled);
  }
  useEffect(() => {
    if (!enabled || !room || now < room.vote_opens) return;
    const left = room.deadline - now;
    const key = [
      room.id,
      room.turn,
      left <= 10 ? 10 : left <= 30 ? 30 : 60,
    ].join("/");
    if (last.current === key || left <= 0) return;
    last.current = key;
    const audio = context.current;
    if (audio) {
      const tone = audio.createOscillator(),
        gain = audio.createGain();
      gain.gain.setValueAtTime(0.075, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.28);
      tone.frequency.value = left <= 10 ? 880 : 620;
      tone.connect(gain).connect(audio.destination);
      tone.start();
      tone.stop(audio.currentTime + 0.3);
    }
    if (
      document.hidden &&
      "Notification" in window &&
      Notification.permission === "granted"
    ) {
      try {
        const notice = new Notification(
          translate(zh, "Your turn in ") + room.id,
          {
            body: duration(left) + translate(zh, " remaining"),
            tag: "moonfall-" + room.id,
          },
        );
        desktop.current = notice;
        notice.onclick = () => {
          window.focus();
          open?.(room.id);
          notice.close();
        };
      } catch {
        /* Some browsers require a service worker. */
      }
    }
  }, [enabled, room, now, zh, open]);
  return (
    <button className="alerts quiet" aria-pressed={enabled} onClick={toggle}>
      <Icon id="bell" />{" "}
      <span>
        {translate(zh, "Turn alerts")} ·{" "}
        {zh ? (enabled ? "開啟" : "關閉") : enabled ? "on" : "off"}
      </span>
    </button>
  );
}
