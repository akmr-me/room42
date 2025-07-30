// ffmpeg-stream.js
import ffmpeg from "fluent-ffmpeg";
import fs from "fs";
import path from "path";

const outputDir = path.join(__dirname, "public", "hls");
function startFFmpeg(port: number) {
  const inputRtpUrl = `udp://127.0.0.1:${port}`;
  const outputDir = path.join(__dirname, "public", "hls", String(port));

  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  ffmpeg.setFfmpegPath(
    "C:\\ffmpeg\\ffmpeg-7.1.1-essentials_build\\bin\\ffmpeg.exe"
  );

  ffmpeg(inputRtpUrl)
    .inputFormat("mpegts")
    .videoCodec("libx264")
    .addOptions([
      "-preset veryfast",
      "-tune zerolatency",
      "-f hls",
      "-hls_time 4",
      "-hls_list_size 5",
      "-hls_flags delete_segments",
      "-hls_segment_filename",
      path.join(outputDir, "segment-%03d.ts"),
    ])
    .output(path.join(outputDir, "stream.m3u8"))
    .on("start", (cmd) => {
      console.log("✅ FFmpeg started with:", cmd);
    })
    .on("error", (err, stdout, stderr) => {
      console.error("❌ FFmpeg error:", err.message);
      console.error(stderr);
    })
    .on("end", () => {
      console.log("🛑 FFmpeg process ended");
    })
    .run();
}

export default startFFmpeg;
