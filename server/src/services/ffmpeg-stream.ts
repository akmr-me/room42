import ffmpeg from "fluent-ffmpeg";
import fs from "fs";
import path from "path";
import net from "net";

async function createMediaSoupSDP(
  videoPort: number,
  videoConsumer: any,
  audioPort?: number,
  audioConsumer?: any
) {
  let sdpContent = `v=0
o=- 0 0 IN IP4 127.0.0.1
s=MediaSoup Stream
c=IN IP4 127.0.0.1
t=0 0`;

  // Add video stream with actual MediaSoup parameters
  if (videoConsumer) {
    const videoRtpParams = videoConsumer.rtpParameters;
    const videoCodec = videoRtpParams.codecs[0];
    const videoPayloadType = videoCodec.payloadType;

    console.log(`Video codec:`, videoCodec);

    sdpContent += `
m=video ${videoPort} RTP/AVP ${videoPayloadType}`;

    // Add rtpmap based on actual codec
    if (videoCodec.mimeType.toLowerCase().includes("vp8")) {
      sdpContent += `
a=rtpmap:${videoPayloadType} VP8/${videoCodec.clockRate}`;
    } else if (videoCodec.mimeType.toLowerCase().includes("h264")) {
      sdpContent += `
a=rtpmap:${videoPayloadType} H264/${videoCodec.clockRate}`;
      // Add H264 specific parameters
      if (videoCodec.parameters) {
        const fmtpParams = [];
        if (videoCodec.parameters["packetization-mode"]) {
          fmtpParams.push(
            `packetization-mode=${videoCodec.parameters["packetization-mode"]}`
          );
        }
        if (videoCodec.parameters["profile-level-id"]) {
          fmtpParams.push(
            `profile-level-id=${videoCodec.parameters["profile-level-id"]}`
          );
        }
        if (fmtpParams.length > 0) {
          sdpContent += `
a=fmtp:${videoPayloadType} ${fmtpParams.join(";")}`;
        }
      }
    } else if (videoCodec.mimeType.toLowerCase().includes("vp9")) {
      sdpContent += `
a=rtpmap:${videoPayloadType} VP9/${videoCodec.clockRate}`;
    }

    sdpContent += `
a=sendonly`;
  }

  // Add audio stream with actual MediaSoup parameters
  if (audioPort && audioConsumer) {
    const audioRtpParams = audioConsumer.rtpParameters;
    const audioCodec = audioRtpParams.codecs[0];
    const audioPayloadType = audioCodec.payloadType;

    console.log(`Audio codec:`, audioCodec);

    sdpContent += `
m=audio ${audioPort} RTP/AVP ${audioPayloadType}`;

    // Add rtpmap based on actual codec
    if (audioCodec.mimeType.toLowerCase().includes("opus")) {
      sdpContent += `
a=rtpmap:${audioPayloadType} opus/${audioCodec.clockRate}/${
        audioCodec.channels || 2
      }`;
    } else if (audioCodec.mimeType.toLowerCase().includes("pcma")) {
      sdpContent += `
a=rtpmap:${audioPayloadType} PCMA/${audioCodec.clockRate}`;
    } else if (audioCodec.mimeType.toLowerCase().includes("pcmu")) {
      sdpContent += `
a=rtpmap:${audioPayloadType} PCMU/${audioCodec.clockRate}`;
    }

    sdpContent += `
a=sendonly`;
  }

  sdpContent += "\n";
  return sdpContent;
}

// Store active FFmpeg processes to avoid duplicates
const activeProcesses = new Map<number, any>();
function isPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.once("listening", () => {
      server.close(() => resolve(true));
    });
    server.listen(port, "127.0.0.1");
  });
}
async function startFFmpegForPeer(peer: any) {
  const videoPort = peer.videoPort;
  const audioPort = peer.audioPort;

  if (!videoPort) {
    console.log("No video port available, skipping FFmpeg start");
    return;
  }
  if (!(await isPortAvailable(videoPort))) {
    console.log(
      `❌ Port ${videoPort} is still in use. Retrying in 1 second...`
    );
    await new Promise((res) => setTimeout(res, 1000));
    return startFFmpegForPeer(peer); // 🔁 Retry with delay
  }

  if (activeProcesses.has(videoPort)) {
    console.log(
      `FFmpeg already running for port ${videoPort}, stopping it first`
    );
    const existingProcess = activeProcesses.get(videoPort);
    existingProcess.kill("SIGINT");
    activeProcesses.delete(videoPort);
    // Wait for process to fully stop
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  const outputDir = path.join(
    process.cwd(),
    "public",
    "hls",
    String(videoPort)
  );

  // Ensure output directory exists
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  // Get the actual RTP parameters from the consumers to build proper SDP
  const videoConsumer = peer.videoConsumer;
  const audioConsumer = peer.audioConsumer;

  // Create SDP with actual MediaSoup RTP parameters
  const sdpContent = await createMediaSoupSDP(
    videoPort,
    videoConsumer,
    audioPort,
    audioConsumer
  );
  const sdpPath = path.join(outputDir, "stream.sdp");
  fs.writeFileSync(sdpPath, sdpContent);

  console.log(
    `Created MediaSoup SDP file with video:${videoPort}${
      audioPort ? `, audio:${audioPort}` : ""
    }`
  );
  console.log(`SDP content:\n${sdpContent}`);

  ffmpeg.setFfmpegPath(
    "C:\\ffmpeg\\ffmpeg-7.1.1-essentials_build\\bin\\ffmpeg.exe"
  );

  const ffmpegProcess = ffmpeg(sdpPath)
    .inputOptions([
      "-protocol_whitelist",
      "file,udp,rtp",
      "-fflags",
      "+genpts+discardcorrupt+nobuffer",
      "-avoid_negative_ts",
      "make_zero",
      "-analyzeduration",
      "10000000", // Reduced to 1 second
      "-probesize",
      "10000000", // Reduced to 1MB
      "-buffer_size",
      "212992", // Increased buffer size
      "-reorder_queue_size",
      "500",
      "-max_delay",
      "0", // Minimize delay
      "-rtbufsize",
      "100M", // Large real-time buffer
      "-thread_queue_size",
      "1024", // Increase thread queue
    ])
    .videoCodec("libx264")
    .addOptions([
      "-preset",
      "ultrafast", // Changed from veryfast to ultrafast
      "-tune",
      "zerolatency",
      "-g",
      "30",
      "-sc_threshold",
      "0",
      // "-copyts", // Copy timestamps
      // "-start_at_zero",
      "-f",
      "hls",
      "-hls_time",
      "1", // Reduced segment time to 1 second
      "-hls_list_size",
      "5", // Reduced playlist size
      "-hls_flags",
      // "delete_segments+independent_segments+split_by_time",
      "delete_segments+split_by_time",
      "-hls_segment_type",
      "mpegts",
      "-hls_segment_filename",
      path.join(outputDir, "segment_%03d.ts"),
      "-hls_playlist_type",
      "event",
      "-hls_allow_cache",
      "0",
      "-hls_start_number_source",
      "epoch",
      "-loglevel",
      "info", // Reduced log level to reduce spam
    ]);

  // Add audio codec and mapping if audio is available
  if (audioPort && audioConsumer) {
    ffmpegProcess.audioCodec("aac");
    ffmpegProcess.addOptions([
      "-ac",
      "2", // Force stereo
      "-ar",
      "48000", // Force 48kHz sample rate
      "-ab",
      "128k", // Audio bitrate
      "-map",
      "0:v:0",
      "-map",
      "0:a:0",
    ]);
  } else {
    ffmpegProcess.addOptions(["-map", "0:v:0"]);
  }

  ffmpegProcess
    .output(path.join(outputDir, "stream.m3u8"))
    .on("start", (cmd) => {
      console.log(
        `✅ FFmpeg started for video:${videoPort}${
          audioPort ? ` audio:${audioPort}` : ""
        }:`
      );
      console.log(`Command: ${cmd}`);

      // Check if output directory and files are being created
      setTimeout(() => {
        const m3u8Path = path.join(outputDir, "stream.m3u8");
        if (fs.existsSync(m3u8Path)) {
          console.log("✅ M3U8 playlist file created");
          const content = fs.readFileSync(m3u8Path, "utf8");
          console.log(
            "M3U8 content snippet:",
            content.substring(0, 200) + "..."
          );
        } else {
          console.log("❌ M3U8 playlist file not found");
        }

        // List all files in output directory
        const files = fs.readdirSync(outputDir);
        console.log("Output directory files:", files);

        // Check for .ts segment files
        const tsFiles = files.filter((f) => f.endsWith(".ts"));
        if (tsFiles.length > 0) {
          console.log(`✅ ${tsFiles.length} HLS segments created`);
        } else {
          console.log("❌ No HLS segments found");
        }
      }, 15000); // Further increased timeout
    })
    .on("stderr", (stderrLine) => {
      // Log all FFmpeg output for debugging
      console.log(`FFmpeg (${videoPort}):`, stderrLine);
    })
    .on("error", (err, stdout, stderr) => {
      console.error(`❌ FFmpeg error for port ${videoPort}:`, err.message);
      // Log the last part of stderr for debugging
      if (stderr) {
        const lines = stderr.split("\n").slice(-30);
        console.error("Last stderr lines:", lines.join("\n"));
      }
      activeProcesses.delete(videoPort);
    })
    .on("end", () => {
      console.log(`🛑 FFmpeg process ended for port ${videoPort}`);
      activeProcesses.delete(videoPort);
    });

  activeProcesses.set(videoPort, ffmpegProcess);
  ffmpegProcess.run();

  // Store reference in peer for cleanup
  peer.ffmpegProcess = ffmpegProcess;
  peer.streamingPort = videoPort;

  return ffmpegProcess;
}

// Helper function to create SDP file
function createSDPFile(
  port: number,
  codecInfo?: { mimeType: string; clockRate: number }
) {
  const defaultCodec = codecInfo || { mimeType: "video/VP8", clockRate: 90000 };

  let payloadType = 96;
  let rtpMap = "";
  let fmtp = "";

  // Map MediaSoup codecs to RTP payload formats
  switch (defaultCodec.mimeType) {
    case "video/VP8":
      payloadType = 96;
      rtpMap = `a=rtpmap:${payloadType} VP8/${defaultCodec.clockRate}`;
      break;
    case "video/H264":
      payloadType = 97;
      rtpMap = `a=rtpmap:${payloadType} H264/${defaultCodec.clockRate}`;
      fmtp = `a=fmtp:${payloadType} packetization-mode=1;profile-level-id=42e01f`;
      break;
    case "video/VP9":
      payloadType = 98;
      rtpMap = `a=rtpmap:${payloadType} VP9/${defaultCodec.clockRate}`;
      break;
    default:
      // Default to VP8
      rtpMap = `a=rtpmap:96 VP8/90000`;
  }

  const sdpContent = `v=0
o=- 0 0 IN IP4 127.0.0.1
s=MediaSoup Stream
c=IN IP4 127.0.0.1
t=0 0
m=video ${port} RTP/AVP ${payloadType}
${rtpMap}
${fmtp}
a=sendonly
`;

  return sdpContent;
}

// Function to stop FFmpeg process for a specific port
function stopFFmpeg(port: number) {
  const process = activeProcesses.get(port);
  if (process) {
    process.kill("SIGINT");
    activeProcesses.delete(port);
    console.log(`Stopped FFmpeg for port ${port}`);
  }
}

// export default startFFmpeg;
export {
  stopFFmpeg,
  createSDPFile,
  // startFFmpegUDP,
  // testRTPFlow,
  // startFFmpegWithBothStreams,
  startFFmpegForPeer,
  // testRTPData,
  activeProcesses,
  // createCorrectSDP,
};
