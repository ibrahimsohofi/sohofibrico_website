const path = require("node:path");
const fs = require("node:fs");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const mysql = require("mysql2/promise");
const dotenv = require("dotenv");
const {registerShopRoutes, expireShopReservations, autoCancelPending, EXPIRY_INTERVAL_MS} = require("./shop/shopRoutes");
const {registerAuthRoutes, SECRET_MIN} = require("./shop/authRoutes");
const {registerStaffRoutes, STAFF_SECRET_MIN} = require("./shop/staffRoutes");
const {migrate} = require("./shop/migrations");
const {notifyStockAlerts} = require("./shop/stockAlerts");
const {emailConfigured, whatsappConfigured, staffAlertEmails, staffAlertPhones} = require("./shop/notify");

// backend/.env is the API's own config (same file scripts/local-mysql.sh reads). The root .env
// belongs to the Vite frontend and only holds public VITE_* values.
dotenv.config({path: path.resolve(__dirname, ".env")});

const app = express();
const port = Number(process.env.PORT || 5001);
const allowedOrigins = (process.env.SHOP_ALLOWED_ORIGINS || "http://localhost:5176")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.set("trust proxy", process.env.TRUST_PROXY === "1");
// Security headers. The API answers JSON and product images only, so no HTML policy is needed and
// uploads must stay embeddable from the storefront origin (cross-origin resource policy).
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: {policy: "cross-origin"},
}));
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes("*") || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error("Origin not allowed"));
  },
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  maxAge: 86400,
}));
app.use(express.json({limit: "32kb"}));

// Structured request log (one JSON line per request) so a host's log viewer stays readable and
// slow or failing routes stand out. LOG_REQUESTS=0 turns it off; health checks are always skipped.
if (process.env.LOG_REQUESTS !== "0") {
  app.use((req, res, next) => {
    const started = process.hrtime.bigint();
    res.on("finish", () => {
      if (req.path === "/health") return;
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      const line = {
        at: new Date().toISOString(),
        method: req.method,
        path: req.originalUrl.split("?")[0],
        status: res.statusCode,
        ms: Math.round(ms),
      };
      if (res.statusCode >= 500) console.error(JSON.stringify(line));
      else console.log(JSON.stringify(line));
    });
    next();
  });
}

const uploadsDir = path.resolve(
  process.env.SHOP_UPLOADS_DIR || path.join(__dirname, "../../products_manager/backend/uploads"),
);
// Tell the catalogue whether product photos can really be served. Without the folder the storefront
// falls back to its shelf-label tile (and skips the image requests entirely).
const uploadsAvailable = (() => {
  try {
    return fs.statSync(uploadsDir).isDirectory();
  } catch {
    return false;
  }
})();
if (process.env.SHOP_IMAGES_AVAILABLE === undefined) {
  process.env.SHOP_IMAGES_AVAILABLE = uploadsAvailable ? "1" : "0";
}
app.use("/uploads", express.static(uploadsDir, {maxAge: "1d", index: false, redirect: false}));
// Missing images are routine (the storefront swaps in its shelf-label tile on error): plain 404, no error log.
app.use("/uploads", (_req, res) => {
  res.status(404).type("text/plain").send("Not found");
});

const dbHost = process.env.DB_HOST || "127.0.0.1";
// MySQL 8.4 authenticates with caching_sha2_password. Against a loopback server the driver may
// fetch the RSA public key to finish the handshake; over a network that fetch is unsafe, so any
// other host must use TLS (DB_TLS=1) instead.
const dbTls = process.env.DB_TLS === "1";
const loopbackHost = ["127.0.0.1", "localhost", "::1"].includes(dbHost);

const pool = mysql.createPool({
  host: dbHost,
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "products_manager",
  port: Number(process.env.DB_PORT || 3306),
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 10),
  queueLimit: 0,
  timezone: "Z",
  decimalNumbers: true,
  charset: "utf8mb4",
  ...(dbTls ? {ssl: {rejectUnauthorized: true}} : {allowPublicKeyRetrieval: loopbackHost}),
});

registerShopRoutes(app, () => pool);
registerAuthRoutes(app, () => pool);
registerStaffRoutes(app, () => pool);
if (String(process.env.SHOP_AUTH_SECRET || "").trim().length < SECRET_MIN) {
  console.warn(`SHOP_AUTH_SECRET is missing or shorter than ${SECRET_MIN} characters: customer accounts are disabled`);
}
if (String(process.env.SHOP_STAFF_SECRET || "").trim().length < STAFF_SECRET_MIN) {
  console.warn(`SHOP_STAFF_SECRET is missing or shorter than ${STAFF_SECRET_MIN} characters: the /equipe back office is disabled`);
}
if (!emailConfigured(process.env) && !whatsappConfigured(process.env)) {
  console.warn("No message channel configured (RESEND_API_KEY + SHOP_EMAIL_FROM, or SHOP_WHATSAPP_WEBHOOK_URL): customer messages and staff alerts only reach the server log");
}
if (staffAlertEmails(process.env).length === 0 && staffAlertPhones(process.env).length === 0) {
  console.warn("No staff alert destination configured (SHOP_STAFF_ALERT_EMAIL / SHOP_STAFF_ALERT_WHATSAPP): new orders are only logged");
}
if (autoCancelPending(process.env)) {
  console.warn("SHOP_AUTO_CANCEL_PENDING=1: pending orders whose stock hold expires are cancelled automatically");
}
if (!uploadsAvailable) {
  console.warn(`Product photos are unavailable (${uploadsDir} does not exist): the storefront uses its shelf-label tiles. Set SHOP_UPLOADS_DIR or VITE_SHOP_IMAGE_BASE to serve them.`);
}

app.get("/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({
      ok: true,
      service: "sohofi-storefront-api",
      accounts: String(process.env.SHOP_AUTH_SECRET || "").trim().length >= SECRET_MIN,
      staff: String(process.env.SHOP_STAFF_SECRET || "").trim().length >= STAFF_SECRET_MIN,
      email: emailConfigured(process.env),
      whatsapp: whatsappConfigured(process.env),
      staff_alerts: staffAlertEmails(process.env).length + staffAlertPhones(process.env).length,
      auto_cancel_pending: autoCancelPending(process.env),
      uploads: uploadsAvailable,
    });
  } catch {
    res.status(503).json({ok: false, service: "sohofi-storefront-api"});
  }
});

app.use((error, _req, res, _next) => {
  if (res.headersSent) return;
  if (error.type === "entity.too.large") {
    return res.status(413).json({success: false, error: "Requête trop volumineuse"});
  }
  if (error.message === "Origin not allowed") {
    return res.status(403).json({success: false, error: "Origin not allowed"});
  }
  // Client errors raised by middleware (e.g. malformed JSON body -> 400) are not server faults.
  const status = Number(error.status || error.statusCode);
  if (error.expose && status >= 400 && status < 500) {
    return res.status(status).json({success: false, error: status === 400 ? "Requête invalide" : "Requête refusée"});
  }
  console.error("Storefront API error:", error);
  return res.status(500).json({success: false, error: "Service momentanément indisponible"});
});

async function start() {
  await pool.query("SELECT 1");
  await migrate(pool);
  await expireShopReservations(pool);
  const expiryTimer = setInterval(() => {
    expireShopReservations(pool).catch((error) => console.error("Shop reservation expiry failed:", error.message));
    // Back-in-stock alerts ride the same 30-second tick: a product that returns to the shelf
    // (e.g. staff cancelling or an edit in Products Manager) notifies its waiting shoppers.
    notifyStockAlerts(pool, process.env).catch((error) =>
      console.error("Stock alert worker failed:", error.message)
    );
  }, EXPIRY_INTERVAL_MS);
  expiryTimer.unref();
  notifyStockAlerts(pool, process.env).catch((error) =>
    console.error("Stock alert worker failed:", error.message)
  );
  const server = app.listen(port, "0.0.0.0", () => {
    console.log(`SOHOFI storefront API listening on ${port}`);
  });

  const shutdown = async () => {
    clearInterval(expiryTimer);
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

start().catch(async (error) => {
  console.error("Could not start SOHOFI storefront API:", error.message);
  await pool.end();
  process.exit(1);
});
