// mediasoupFFmpeg.ts - Fixed version
import { Router, Transport, Producer } from "mediasoup/node/lib/types";

export async function createPlainConsumer(
  router: Router,
  producer: Producer,
  port = 5006
) {
  try {
    console.log(
      `Creating plain consumer for producer ${producer.id} on port ${port}`
    );

    // Create plain transport for RTP forwarding
    const rtpTransport = await router.createPlainTransport({
      listenIp: { ip: "127.0.0.1", announcedIp: undefined },
      rtcpMux: false,
      comedia: false, // Set to false for explicit connection
      enableSrtp: false,
      enableSctp: false,
      // Explicitly set port range or let MediaSoup assign
      // portRange: {
      //   min: port,
      //   max: port + 1,
      // },
    });

    console.log(`Created plain transport: ${rtpTransport.id}`);

    // Get transport tuple info
    const transportTuple = rtpTransport.tuple;
    console.log(
      `Transport listening on: ${transportTuple.localIp}:${transportTuple.localPort}`
    );

    // Connect the transport to send RTP to FFmpeg
    await rtpTransport.connect({
      ip: "127.0.0.1",
      port: port,
      rtcpPort: port + 1,
    });

    console.log(
      `Connected plain transport to send RTP to 127.0.0.1:${port}/${port + 1}`
    );

    // Create consumer with proper RTP capabilities
    const consumer = await rtpTransport.consume({
      producerId: producer.id,
      rtpCapabilities: router.rtpCapabilities,
      paused: false,
    });

    console.log(`Created consumer ${consumer.id} for producer ${producer.id}`);
    console.log(`Consumer kind: ${consumer.kind}, type: ${consumer.type}`);
    console.log(
      `Consumer SSRC: ${consumer.rtpParameters?.encodings?.[0]?.ssrc}`
    );
    console.log(
      `Consumer payload types:`,
      consumer.rtpParameters.codecs.map((c) => c.payloadType)
    );

    // Handle consumer events
    consumer.on("transportclose", () => {
      console.log(`Consumer ${consumer.id} transport closed`);
    });

    consumer.on("producerclose", () => {
      console.log(`Consumer ${consumer.id} producer closed`);
    });

    consumer.on("producerpause", () => {
      console.log(`Consumer ${consumer.id} producer paused`);
    });

    consumer.on("producerresume", () => {
      console.log(`Consumer ${consumer.id} producer resumed`);
    });

    // Transport event handlers
    rtpTransport.on("routerclose", () => {
      console.log(`Plain transport ${rtpTransport.id} router closed`);
    });

    // Ensure consumer is active
    if (consumer.paused) {
      await consumer.resume();
      console.log(`Consumer ${consumer.id} resumed`);
    }

    return {
      consumer,
      transport: rtpTransport,
      actualPort: transportTuple.localPort, // Return actual assigned port
    };
  } catch (error) {
    console.error("Error creating plain consumer:", error);
    throw error;
  }
}
