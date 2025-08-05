"use client";

import { createContext, useContext, useMemo } from "react";
import { io } from "socket.io-client";

import { Socket } from "socket.io-client";
import type { DefaultEventsMap } from "@socket.io/component-emitter";

type SocketContextType = {
  socket: Socket<DefaultEventsMap, DefaultEventsMap>;
};

const SocketContext = createContext<SocketContextType | undefined>(undefined);

import { PropsWithChildren } from "react";
import { getSocket } from "./socketInstance";

export default function SocketProvider({
  children,
}: PropsWithChildren<object>) {
  const socket = getSocket();

  return (
    <SocketContext.Provider value={{ socket }}>
      {children}
    </SocketContext.Provider>
  );
}

export const useSocket = () => {
  const context = useContext(SocketContext);
  if (!context) {
    throw new Error("usePeer must be used within a PeerProvider");
  }
  return context;
};
