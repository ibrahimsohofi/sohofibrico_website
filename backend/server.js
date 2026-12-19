const path = require("node:path");
const express = require("express");
const cors = require("cors");
const mysql = require("mysql2/promise");
const dotenv = require("dotenv");
const {ensureShopTables, registerShopRoutes, expireShopReservations, EXPIRY_INTERVAL_MS} = require("./shop/shopRoutes");

dotenv.config({path: path.resolve(__dirname, "../.env")});

const app = express();
const port = Number(process.env.PORT || 5001);
const allowedOrigins = (process.env.SHOP_ALLOWED_ORIGINS || "http://localhost:5176")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.set("trust proxy", process.env.TRUST_PROXY === "1");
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

const uploadsDir = path.resolve(
  process.env.SHOP_UPLOADS_DIR || path.join(__dirname, "../../products_manager/backend/uploads"),
);
app.use("/uploads", express.static(uploadsDir, {fallthrough: false, maxAge: "1d"}));

const pool = mysql.createPool({
  host: process.env.DB_HOST || "127.0.0.1",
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
});

registerShopRoutes(app, () => pool);

app.get("/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ok: true, service: "sohofi-storefront-api"});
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
  console.error("Storefront API error:", error);
  return res.status(500).json({success: false, error: "Service momentanément indisponible"});
});

async function start() {
  await pool.query("SELECT 1");
  await ensureShopTables(pool);
  await expireShopReservations(pool);
  const expiryTimer = setInterval(() => {
    expireShopReservations(pool).catch((error) => console.error("Shop reservation expiry failed:", error.message));
  }, EXPIRY_INTERVAL_MS);
  expiryTimer.unref();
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
