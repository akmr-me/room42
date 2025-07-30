// lib/socket.ts
import { io, Socket } from "socket.io-client";

let socket: Socket;

export const getSocket = () => {
  if (!socket) {
    socket = io("http://localhost:8000", {
      transports: ["websocket"],
      autoConnect: false, // you control when to connect
    });
  }
  return socket;
};
