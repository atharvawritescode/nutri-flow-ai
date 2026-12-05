require("dotenv").config();
const express = require("express");
const path = require("path");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const mongoose = require("mongoose");
const store = require("./src/store");

const app = express();
app.use(express.static(path.join(__dirname, "..", "public")));
const JWT_SECRET = process.env.JWT_SECRET || "";
const allowedInterests = [
  "Personalized nutrition",
  "Nutrition consultation",
  "Nutrition education",
  "General question"
];
const allowedStatuses = ["new", "contacted", "completed", "archived"];

app.disable("x-powered-by");
app.use(helmet({ crossOriginResourcePolicy: { policy: "same-site" } }));
app.use(express.json({ limit: "20kb" }));
app.use(express.urlencoded({ extended: false, limit: "20kb" }));

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many requests. Please try again in a few minutes." }
});
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many login attempts. Please try again later." }
});
app.use("/api", apiLimiter);

function cleanText(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}
function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
function authenticate(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token || !JWT_SECRET) return res.status(401).json({ error: "Authentication required." });
  try {
    req.admin = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: "Your session is invalid or expired. Please sign in again." });
  }
}

app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "NutriFlow AI API",
    storage: mongoose.connection.readyState === 1 ? "mongodb" : "json"
  });
});

app.post("/api/consultations", async (req, res) => {
  const name = cleanText(req.body?.name, 100);
  const email = cleanText(req.body?.email, 160).toLowerCase();
  const interest = cleanText(req.body?.interest, 80);
  const message = cleanText(req.body?.message, 1200);

  if (name.length < 2) return res.status(400).json({ error: "Please enter your name." });
  if (!validEmail(email)) return res.status(400).json({ error: "Please enter a valid email address." });
  if (!allowedInterests.includes(interest)) return res.status(400).json({ error: "Please choose a valid service." });

  try {
    const record = await store.createConsultation({ name, email, interest, message, status: "new" });
    return res.status(201).json({ message: "Consultation request received.", id: String(record._id || record.id) });
  } catch (error) {
    console.error("Consultation save failed:", error.message);
    return res.status(500).json({ error: "We couldn't save your request. Please try again later." });
  }
});

// Admin sign-in uses credentials configured in backend/.env. No public registration route.
app.post("/api/admin/login", loginLimiter, async (req, res) => {
  const email = cleanText(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  const adminEmail = cleanText(process.env.ADMIN_EMAIL, 160).toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || "";
  if (!adminEmail || !adminPassword || !JWT_SECRET || JWT_SECRET.length < 32) {
    return res.status(503).json({ error: "Admin login is not configured. Set ADMIN_EMAIL, ADMIN_PASSWORD and a 32+ character JWT_SECRET." });
  }
  const passwordMatches = await bcrypt.compare(password, await bcrypt.hash(adminPassword, 10));
  if (email !== adminEmail || !passwordMatches) return res.status(401).json({ error: "Invalid email or password." });
  const token = jwt.sign({ role: "admin", email: adminEmail }, JWT_SECRET, { expiresIn: "8h" });
  return res.json({ token, tokenType: "Bearer", expiresIn: "8h" });
});

app.get("/api/admin/consultations", authenticate, async (_req, res) => {
  try {
    const records = await store.listConsultations();
    res.json({ total: records.length, consultations: records });
  } catch (error) {
    console.error("Consultation list failed:", error.message);
    res.status(500).json({ error: "Unable to load consultation requests." });
  }
});

app.patch("/api/admin/consultations/:id", authenticate, async (req, res) => {
  const status = cleanText(req.body?.status, 20);
  if (!allowedStatuses.includes(status)) return res.status(400).json({ error: "Choose a valid status." });
  try {
    const record = await store.updateConsultation(req.params.id, status);
    if (!record) return res.status(404).json({ error: "Consultation not found." });
    res.json({ message: "Consultation updated.", consultation: record });
  } catch (error) {
    console.error("Consultation update failed:", error.message);
    res.status(500).json({ error: "Unable to update consultation." });
  }
});

app.delete("/api/admin/consultations/:id", authenticate, async (req, res) => {
  try {
    const deleted = await store.deleteConsultation(req.params.id);
    if (!deleted) return res.status(404).json({ error: "Consultation not found." });
    res.json({ message: "Consultation deleted." });
  } catch (error) {
    console.error("Consultation delete failed:", error.message);
    res.status(500).json({ error: "Unable to delete consultation." });
  }
});

if (require.main === module) {
  store.ensureFile();

  const PORT = Number(process.env.PORT) || 3000;

  app.listen(PORT, () => {
    console.log(`NutriFlow AI running on port ${PORT}`);
  });
}

module.exports = app;