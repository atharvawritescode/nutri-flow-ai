
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const mongoose = require("mongoose");

const DATA_DIR = path.join(__dirname, "..", "data");
const DATA_FILE = path.join(DATA_DIR, "consultations.json");

let connectionPromise;

const consultationSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true },
  interest: { type: String, required: true },
  message: { type: String, default: "" },
  status: {
    type: String,
    enum: ["new", "contacted", "completed", "archived"],
    default: "new"
  }
}, { timestamps: true });

const Consultation =
  mongoose.models.Consultation ||
  mongoose.model("Consultation", consultationSchema);

async function connectDatabase() {
  if (!process.env.MONGODB_URI) {
    if (process.env.VERCEL) {
      throw new Error("MongoDB is required on Vercel.");
    }
    return false;
  }

  if (mongoose.connection.readyState === 1) return true;

  if (!connectionPromise) {
    connectionPromise = mongoose.connect(process.env.MONGODB_URI)
      .catch(error => {
        connectionPromise = null;
        throw error;
      });
  }

  await connectionPromise;
  return true;
}

function ensureFile() {
  if (process.env.VERCEL) return;

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, "[]", "utf8");
  }
}

function readFile() {
  ensureFile();
  return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
}

function writeFile(records) {
  ensureFile();
  fs.writeFileSync(DATA_FILE, JSON.stringify(records, null, 2));
}

async function createConsultation(data) {
  if (await connectDatabase()) {
    return await Consultation.create(data);
  }

  const records = readFile();
  const record = {
    id: crypto.randomUUID(),
    ...data,
    createdAt: new Date().toISOString()
  };

  records.push(record);
  writeFile(records);
  return record;
}

async function listConsultations() {
  if (await connectDatabase()) {
    return await Consultation.find().sort({ createdAt: -1 }).lean();
  }

  return readFile().reverse();
}

async function updateConsultation(id, status) {
  if (await connectDatabase()) {
    if (!mongoose.isValidObjectId(id)) return null;

    return await Consultation.findByIdAndUpdate(
      id,
      { status },
      { new: true, runValidators: true }
    ).lean();
  }

  const records = readFile();
  const record = records.find(item => item.id === id);

  if (!record) return null;

  record.status = status;
  writeFile(records);
  return record;
}

async function deleteConsultation(id) {
  if (await connectDatabase()) {
    if (!mongoose.isValidObjectId(id)) return null;

    return await Consultation.findByIdAndDelete(id).lean();
  }

  const records = readFile();
  const updated = records.filter(item => item.id !== id);

  if (updated.length === records.length) return null;

  writeFile(updated);
  return true;
}

module.exports = {
  ensureFile,
  createConsultation,
  listConsultations,
  updateConsultation,
  deleteConsultation
};
