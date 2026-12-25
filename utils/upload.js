const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const multer = require("multer");
const rootDir = require("./pathUtil");

const uploadsDir = path.join(rootDir, "uploads");
fs.mkdirSync(uploadsDir, { recursive: true });

// The stored extension comes from this list, never from the uploaded file name,
// so a file called "page.html" can not be served back as a web page.
const EXTENSIONS = { "image/png": ".png", "image/jpg": ".jpg", "image/jpeg": ".jpg" };

const storage = multer.diskStorage({
  destination: uploadsDir,
  filename: (req, file, cb) => {
    cb(null, crypto.randomBytes(12).toString("hex") + EXTENSIONS[file.mimetype]);
  },
});

const fileFilter = (req, file, cb) => {
  if (EXTENSIONS[file.mimetype]) return cb(null, true);
  const err = new Error("Only JPG, JPEG, and PNG files are allowed");
  err.status = 422;
  cb(err);
};

exports.uploadPhoto = multer({
  storage,
  fileFilter,
  limits: { fileSize: 5 * 1024 * 1024 },
}).single("photo");

// Path saved in the database and used in <img src="/...">
exports.photoPath = (file) => `uploads/${file.filename}`;

exports.removePhoto = (photo) => {
  if (!photo || !photo.startsWith("uploads/")) return;
  fs.unlink(path.join(uploadsDir, path.basename(photo)), (err) => {
    if (err && err.code !== "ENOENT") console.error("Could not delete photo:", err.message);
  });
};
