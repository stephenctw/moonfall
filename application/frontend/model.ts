// JSON views returned by the game registry and the commands the UI sends.
export type Phase =
  | "lobby"
  | "draw"
  | "deal"
  | "confirm"
  | "night"
  | "resolve"
  | "check"
  | "vote"
  | "audit"
  | "closed";
export type Action =
  | "create"
  | "join"
  | "draw"
  | "deal"
  | "confirm"
  | "move"
  | "kill"
  | "check"
  | "vote"
  | "audit"
  | "timeout"
  | "challenge"
  | "revoke"
  | "settle";
type MapText = Record<string, string>;
export type Room = {
  capacity: number;
  vote_opens: number;
  turn: number;
  id: string;
  players: string[];
  pending: string[];
  deadline: number;
  stake: number;
  phase: Phase;
  status?: string;
  challenges: number;
};
export type Lobby = {
  page: number;
  pageSize: number;
  total: number;
  locked: number;
  nonce: number;
  cleared: string[];
  exists: boolean;
  turns: Room[];
  resume?: {
    id: string;
    phase: Phase;
    deadline: number;
    moderating: boolean;
  }[];
  now: number;
  profit: string;
  withdrawals: Record<
    string,
    {
      nonce: number;
      amount: string;
      output: number;
      input: number;
      profit: boolean;
    }[]
  >;
  dust: MapText;
  assets?: { chain: number; operator: string; token: string; portal: string };
  games: Room[];
  balances: Record<string, number>;
  initial: number;
};
export type Game = {
  versions?: { protocol: number; rules: number; economy: number };
  roster?: string[];
  capacity: number;
  discussion: number;
  vote_opens: number;
  fallen: string[];
  eliminated_at?: string;
  hunt_turn: number;
  stage: "hunt" | "potion" | "shot" | "ballot";
  orders: Record<string, MapText>;
  visions: Record<string, MapText>;
  replay?: string;
  tiebreak?: { turn?: number; selected?: string; candidates?: string[] };
  id: string;
  moderator: string;
  fee: number;
  stake: number;
  keys: MapText;
  sessions?: MapText;
  phase: Phase;
  deadline: number;
  due: number;
  round_deadline: number;
  capped: boolean;
  pending: string[];
  at_risk: Record<string, number>;
  turn: number;
  round: number;
  alive: string[];
  roles: MapText;
  confirmed: string[];
  interruption: { missing?: string };
  votes: MapText;
  moves: MapText;
  revotes: number;
  candidates: string[];
  victim: string;
  challenges: string[];
  history: {
    time: number;
    eliminated?: string;
    index?: number;
    turn: number;
    actor: string;
    action: string;
    value: unknown;
  }[];
  result: {
    orders?: MapText;
    time?: number;
    timeout?: "round" | "turn";
    missing?: string;
    pending?: string[];
    penalties?: Record<string, number>;
    waived?: Record<string, string>;
    deadline?: number;
    status?: string;
    winner?: "wolf" | "village" | "";
    payouts: Record<string, number>;
    violations?: {
      reason: string;
      turn?: number;
      actor: string;
      expected?: string;
      actual?: string;
    }[];
    roles?: MapText;
    settled?: boolean;
    index: number;
    block: number;
  };
};
export type Command = {
  roster?: string[];
  capacity?: number;
  discussion?: number;
  game: string;
  action: Action;
  version: 1;
  turn?: number;
  stake: number;
  fee: number;
  value: unknown;
};
