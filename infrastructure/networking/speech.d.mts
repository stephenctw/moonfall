import type { Game } from "../../application/frontend/model";
export function lastWords(g: Game): string[];
export function speaker(
  g: Game,
  now?: number,
): { actor: string; until: number; next?: string } | undefined;
export function canSpeak(g: Game, actor: string): boolean;
export function canWhisper(g: Game, actor: string, peer: string): boolean;

export function canText(g: Game, actor: string, now?: number): boolean;
export function discussionEnds(g: Game): number;
