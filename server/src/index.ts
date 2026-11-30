import express from "express";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { config, providerModes } from "./config.js";
import { openDb } from "./db.js";
import { getClip } from "./providers/speech.js";
import { api } from "./routes/api.js";
import { razorpayRouter } from "./routes/razorpay.js";
import { twilioRouter } from "./routes/twilio.js";
import { startScheduler } from "./scheduler.js";
import { seed } from "./seed.js";
import { initSessionStore } from "./session-store.js";

openDb();
await initSessionStore();
if (process.env.SEED_ON_START !== "off") seed();

const app = express();
app.disable("x-powered-by");

// Webhooks first: they need the raw / urlencoded body, not JSON.
app.use("/webhooks/razorpay", razorpayRouter);
app.use("/twilio", twilioRouter);

app.use(express.json({ limit: "1mb" }));
app.use("/api", api);

// Sarvam TTS clips, fetched by Twilio <Play>.
app.get("/audio/:id.mp3", (req, res) => {
  const clip = getClip(req.params.id);
  if (!clip) return res.status(404).end();
  res.type("audio/mpeg").send(clip);
});

// Serve the built web app in production (npm run build).
const webDist = join(dirname(fileURLToPath(import.meta.url)), "../../web/dist");
if (existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get(/^\/(?!api|twilio|webhooks|audio).*/, (_req, res) => res.sendFile(join(webDist, "index.html")));
}

// Browsers send every cookie set for "localhost" by other local projects; Node's 16 KB header
// limit then rejects requests with 431. Allow up to 1 MB of headers.
createServer({ maxHeaderSize: 1024 * 1024 }, app).listen(config.port, () => {
  console.log(`Paisa Kahan server on http://localhost:${config.port}`);
  console.table(providerModes());
  startScheduler();
});
