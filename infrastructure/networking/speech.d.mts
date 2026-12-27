import type { Game } from "../../application/frontend/model";
export function lastWords(g: Game): string[];
export function canSpeak(g: Game, actor: string): boolean;
export function canWhisper(g: Game, actor: string, peer: string): boolean;
