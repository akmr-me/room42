import React from "react";
import SocketProvider from "@/context/Socket";
import PeerProvider from "@/context/Peer";

export default function StreamLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <SocketProvider>
      <PeerProvider>{children}</PeerProvider>
    </SocketProvider>
  );
}
