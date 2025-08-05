import express from "express";
import http from "http";
import { Server } from "socket.io";
import { registerSocketEvents } from "./sockets/signaling";
import path from "path";
import cors from "cors";

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    // origin: "http://localhost:3000",
    origin: "*",
    methods: ["GET", "POST"],
  },
});

// middleware
app.use(express.json());
app.use(cors());
// app.use("/api", require("./routes").default);

app.use(express.static(path.join(process.cwd(), "public")));

// Socker
io.on("connection", (socket) => {
  registerSocketEvents(io, socket);
});

export default server;
