import {
  app,
  remote,
  realFunds,
} from "../../infrastructure/deployment/deployment";
import React from "react";
import { Feedback } from "./Discover";
import { useGameConnection, type GameConnection } from "./useGameConnection";
import { useRooms, type Rooms } from "./useRooms";
import { gameActions } from "./gameActions";
import { RoomPage } from "./RoomPage";
import { LobbyPage } from "./LobbyPage";
import { GameHeader } from "./GameHeader";
import { WalletStatus } from "./WalletStatus";
export type PageProps = {
  connection: GameConnection;
  rooms: Rooms;
  play: ReturnType<typeof gameActions>;
  menu?: React.ReactNode;
  pool?: React.ReactNode;
};
export function App({
  menu,
  pool,
}: {
  menu?: React.ReactNode;
  pool?: React.ReactNode;
}) {
  const connection = useGameConnection();
  const rooms = useRooms(connection);
  const { id, lobby } = connection;
  const props = {
    connection,
    rooms,
    play: gameActions(connection, rooms),
    menu,
    pool,
  };
  return (
    <main>
      <GameHeader {...props} />
      <WalletStatus {...props} />
      {id ? <RoomPage {...props} /> : <LobbyPage {...props} />} <Feedback />
      <footer>
        {realFunds ? (
          "Ethereum mainnet. Stakes, forfeitures and gas cost real funds."
        ) : (
          <>
            {app
              ? remote
                ? "Use a Sepolia test wallet."
                : "Use a local development wallet."
              : "Switch seats at the top to play all seats in this browser."}{" "}
            Test credits have no monetary value.
          </>
        )}
        {!app && (
          <span>
            Operator revenue · {lobby?.balances.deployer ?? 0} test CTSI
          </span>
        )}
      </footer>
    </main>
  );
}
