"use client";

import {
  createContext,
  useContext,
  useRef,
  useState,
  useMemo,
  useCallback,
  useEffect,
} from "react";
import { PropsWithChildren } from "react";
import * as mediasoupClient from "mediasoup-client";
import {
  RtpCapabilities,
  TransportOptions,
  Transport,
  Device,
} from "mediasoup-client/types";
import { useSocket } from "./Socket";

interface PeerContextType {
  device: mediasoupClient.Device | null;
  sendTransport: Transport | null;
  recvTransport: Transport | null;
  createDevice: (
    rtpCapabilities: RtpCapabilities
  ) => Promise<mediasoupClient.Device>;
  createSendTransport: (
    device: mediasoupClient.Device,
    options: TransportOptions
  ) => Transport;
  createRecvTransport: (
    device: mediasoupClient.Device,
    options: TransportOptions
  ) => Transport;
  cleanup: () => void;
  roomId: string;
}

const PeerContext = createContext<PeerContextType | undefined>(undefined);
const DEFAULT_ROOM = "default";

export default function PeerProvider({ children }: PropsWithChildren<object>) {
  const { socket } = useSocket();

  const [device, setDevice] = useState<mediasoupClient.Device | null>(null);
  const [sendTransport, setSendTransport] = useState<Transport | null>(null);
  const [recvTransport, setRecvTransport] = useState<Transport | null>(null);

  const deviceRef = useRef<mediasoupClient.Device | null>(null);
  const sendTransportRef = useRef<Transport | null>(null);
  const recvTransportRef = useRef<Transport | null>(null);

  const roomId = DEFAULT_ROOM;

  const cleanup = useCallback(() => {
    console.log("Cleaning up peer resources...");

    if (sendTransportRef.current) {
      try {
        if (!sendTransportRef.current.close) sendTransportRef.current.close();
        console.log("Send transport closed");
      } catch (err) {
        console.warn("Error closing send transport:", err);
      }
      sendTransportRef.current = null;
      setSendTransport(null);
    }

    if (recvTransportRef.current) {
      try {
        if (!recvTransportRef.current.close) recvTransportRef.current.close();
        console.log("Receive transport closed");
      } catch (err) {
        console.warn("Error closing receive transport:", err);
      }
      recvTransportRef.current = null;
      setRecvTransport(null);
    }

    deviceRef.current = null;
    setDevice(null);
  }, []);

  const createDevice = useCallback(async (rtpCapabilities: RtpCapabilities) => {
    try {
      const newDevice = new mediasoupClient.Device();
      await newDevice.load({ routerRtpCapabilities: rtpCapabilities });

      setDevice(newDevice);
      deviceRef.current = newDevice;
      console.log("Device created successfully");
      return newDevice;
    } catch (err) {
      console.error("Error creating device:", err);
      throw new Error(`Failed to create device: ${(err as Error).message}`);
    }
  }, []);

  const createSendTransport = useCallback(
    (device: mediasoupClient.Device, options: TransportOptions) => {
      console.log("createSendTransport option", options);
      try {
        const newSendTransport = device.createSendTransport(options);

        newSendTransport.on(
          "connect",
          ({ dtlsParameters }, callback, errback) => {
            try {
              socket.emit(
                "connect-transport",
                {
                  transportId: newSendTransport.id,
                  dtlsParameters,
                  roomId,
                  peerId: socket.id,
                },
                (response: { error?: string }) => {
                  if (response?.error) {
                    console.error(
                      "❌ Failed to connect transport:",
                      response.error
                    );
                  } else {
                    console.log("✅ Transport connected");
                  }
                }
              );
              callback();
              console.log("Send transport connected");
            } catch (err) {
              console.error("Error connecting send transport:", err);
              errback(err as Error);
            }
          }
        );

        // Handle transport connection failure
        newSendTransport.on("connectionstatechange", (state) => {
          console.log("Send transport connection state:", state);
          if (state === "failed" || state === "disconnected") {
            console.error("Send transport connection failed");
          }
        });

        // Handle produce
        newSendTransport.on(
          "produce",
          ({ kind, rtpParameters }, callback, errback) => {
            try {
              socket.emit(
                "produce",
                {
                  transportId: newSendTransport.id,
                  kind,
                  rtpParameters,
                  roomId,
                  peerId: socket.id,
                },
                (response: { id?: string; error?: string }) => {
                  if (response && response.error) {
                    console.error("Error in produce response:", response.error);
                    errback(new Error(response.error));
                    return;
                  }
                  const producerId =
                    typeof response === "string" ? response : response?.id;
                  if (producerId) {
                    callback({ id: producerId });
                    console.log(`Producer created for ${kind}: ${producerId}`);
                  } else {
                    errback(new Error("No producer ID received"));
                  }
                }
              );
            } catch (err) {
              console.error("Error in produce event:", err);
              errback(err as Error);
            }
          }
        );
        console.log({ newSendTransport });

        setSendTransport(newSendTransport);
        sendTransportRef.current = newSendTransport;
        console.log("Send transport created successfully");
        return newSendTransport;
      } catch (err) {
        console.error("Error creating send transport:", err);
        throw new Error(
          `Failed to create send transport: ${(err as Error).message}`
        );
      }
    },
    [socket, roomId]
  );

  const createRecvTransport = useCallback(
    (device: mediasoupClient.Device, options: TransportOptions) => {
      try {
        const newRecvTransport = device.createRecvTransport(options);

        // Handle transport connection
        newRecvTransport.on(
          "connect",
          ({ dtlsParameters }, callback, errback) => {
            try {
              socket.emit(
                "connect-transport",
                {
                  transportId: newRecvTransport.id,
                  dtlsParameters,
                  roomId,
                  peerId: socket.id,
                },
                (response: { error?: string }) => {
                  if (response?.error) {
                    console.error(
                      "❌ Failed to connect receive transport:",
                      response.error
                    );
                  } else {
                    console.log("✅ Transport connected");
                  }
                }
              );
              callback();
              console.log("Receive transport connected");
            } catch (err) {
              console.error("Error connecting receive transport:", err);
              errback(err as Error);
            }
          }
        );

        // Handle transport connection failure
        newRecvTransport.on("connectionstatechange", (state) => {
          console.log("Receive transport connection state:", state);
          if (state === "failed" || state === "disconnected") {
            console.error("Receive transport connection failed");
          }
        });

        setRecvTransport(newRecvTransport);
        recvTransportRef.current = newRecvTransport;
        console.log("Receive transport created successfully");
        return newRecvTransport;
      } catch (err) {
        console.error("Error creating receive transport:", err);
        throw new Error(
          `Failed to create receive transport: ${(err as Error).message}`
        );
      }
    },
    [socket, roomId]
  );

  // Socket connection monitoring
  useEffect(() => {
    if (!socket) return;

    const handleSocketConnect = () => {
      console.log("Socket connected successfully");
    };

    const handleSocketDisconnect = (reason: string) => {
      console.log("Socket disconnected:", reason);
      // Clean up resources on socket disconnect
      cleanup();
    };

    const handleSocketError = (error: Error) => {
      console.error("Socket error:", error);
    };

    const handleConnectError = (error: Error) => {
      console.error("Socket connection error:", error);
    };

    socket.on("connect", handleSocketConnect);
    socket.on("disconnect", handleSocketDisconnect);
    socket.on("error", handleSocketError);
    socket.on("connect_error", handleConnectError);

    return () => {
      socket.off("connect", handleSocketConnect);
      socket.off("disconnect", handleSocketDisconnect);
      socket.off("error", handleSocketError);
      socket.off("connect_error", handleConnectError);
    };
  }, [socket, cleanup]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      cleanup();
    };
  }, [cleanup]);

  const value = useMemo<PeerContextType>(
    () => ({
      device,
      sendTransport,
      recvTransport,
      createDevice,
      createSendTransport,
      createRecvTransport,
      cleanup,
      roomId,
    }),
    [
      device,
      sendTransport,
      recvTransport,
      createDevice,
      createSendTransport,
      createRecvTransport,
      cleanup,
      roomId,
    ]
  );

  return <PeerContext.Provider value={value}>{children}</PeerContext.Provider>;
}

export const usePeer = (): PeerContextType => {
  const context = useContext(PeerContext);
  if (!context) {
    throw new Error("usePeer must be used within a PeerProvider");
  }
  return context;
};
