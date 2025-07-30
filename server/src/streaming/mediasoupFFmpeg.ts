import { Router, Transport, Producer } from "mediasoup/node/lib/types";

export async function createPlainConsumer(
  router: Router,
  producer: Producer,
  port = 5006
) {
  const rtpTransport = await router.createPlainTransport({
    listenIp: "127.0.0.1", // or 0.0.0.0
    rtcpMux: false,
    comedia: false,
  });

  // RTP + RTCP port
  await rtpTransport.connect({
    ip: "127.0.0.1",
    port: port, // where FFmpeg will listen
    rtcpPort: port + 1,
  });

  const consumer = await rtpTransport.consume({
    producerId: producer.id,
    rtpCapabilities: router.rtpCapabilities,
    paused: false,
  });

  return {
    consumer,
    transport: rtpTransport,
  };
}
