import { Router, Transport, Producer } from "mediasoup/node/lib/types";

export async function createPlainConsumer(
  router: Router,
  producer: Producer,
  port = 5006
) {
  try {
    console.log(`Creating plain consumer for producer ${producer.id}`);
    console.log(
      `Producer RTP parameters:`,
      JSON.stringify(producer.rtpParameters, null, 2)
    );

    // Create plain transport for RTP forwarding
    const rtpTransport = await router.createPlainTransport({
      listenIp: "127.0.0.1",
      rtcpMux: false,
      comedia: false, // Changed back to false for explicit connection
      enableSrtp: false,
      enableSctp: false,
    });

    console.log(`Created plain transport: ${rtpTransport.id}`);

    // Get the actual assigned ports from the transport
    const transportTuple = rtpTransport.tuple;
    console.log(`Transport tuple:`, transportTuple);

    // Connect the transport to send RTP to FFmpeg
    await rtpTransport.connect({
      ip: "127.0.0.1",
      port: port,
      rtcpPort: port + 1,
    });

    console.log(`Connected plain transport to send RTP to ${port}/${port + 1}`);

    // Create consumer
    const consumer = await rtpTransport.consume({
      producerId: producer.id,
      rtpCapabilities: router.rtpCapabilities,
      paused: false, // Start unpaused
    });

    console.log(`Created consumer ${consumer.id} for producer ${producer.id}`);
    console.log(
      `Consumer RTP parameters:`,
      JSON.stringify(consumer.rtpParameters, null, 2)
    );
    console.log(`Consumer kind: ${consumer.kind}, type: ${consumer.type}`);
    console.log(
      `Consumer paused: ${consumer.paused}, producer paused: ${consumer.producerPaused}`
    );

    // Handle consumer events
    consumer.on("transportclose", () => {
      console.log("Consumer transport closed");
    });

    consumer.on("producerclose", () => {
      console.log("Consumer producer closed");
    });

    consumer.on("producerpause", () => {
      console.log("Consumer producer paused");
    });

    consumer.on("producerresume", () => {
      console.log("Consumer producer resumed");
    });
    // Add transport event logging
    rtpTransport.on("routerclose", () => {
      console.log(`Plain transport ${rtpTransport.id} router closed`);
    });

    // Force resume consumer to ensure it's active
    // setTimeout(async () => {
    await consumer.resume();
    console.log(`Consumer ${consumer.id} resumed`);
    // }, 200);

    return {
      consumer,
      transport: rtpTransport,
    };
  } catch (error) {
    console.error("Error creating plain consumer:", error);
    throw error;
  }
}
