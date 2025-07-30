import { useEffect } from "react";
import { getSocket } from "@/lib/socket";

export const useSocket = () => {
  useEffect(() => {
    const socket = getSocket();
    socket.connect();

    socket.on("connect", () => {
      console.log("Client connected:", socket.id);
    });

    return () => {
      socket.disconnect();
      console.log("Socket disconnected");
    };
  }, []);
};
