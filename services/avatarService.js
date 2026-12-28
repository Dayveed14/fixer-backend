/* ===========================
   PROFILE PHOTOS
   Photos live on Cloudinary; users.avatar_url holds the link.
   Cloudinary crops each one to a 400px square around the face and
   saves a fresh JPEG, which also drops anything hidden in the original
   file, such as where it was taken.
=========================== */
const cloudinary = require("../config/cloudinary");
const User = require("../models/User.model");

const OPTIONS = {
  folder: "fixer/avatars",
  resource_type: "image",
  format: "jpg",
  transformation: [{ width: 400, height: 400, crop: "fill", gravity: "face:center" }],
};

const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });

function upload(buffer) {
  return new Promise((resolve, reject) => {
    cloudinary.uploader
      .upload_stream(OPTIONS, (error, result) => (result ? resolve(result.secure_url) : reject(error)))
      .end(buffer);
  });
}

/** Saves the link and removes the photo it replaces. */
async function replace(userId, url) {
  let previous;
  try {
    previous = await User.setAvatar(userId, url);
  } catch (err) {
    if (url) await cloudinary.deleteAssetByUrl(url);
    if (err.code === "ER_BAD_FIELD_ERROR") {
      throw fail(503, "Profile photos aren't switched on yet. Please try again later.");
    }
    throw err;
  }
  if (previous) await cloudinary.deleteAssetByUrl(previous);
}

async function setPhoto(userId, buffer) {
  let url;
  try {
    url = await upload(buffer);
  } catch (err) {
    console.error("Profile photo upload failed:", err?.message);
    if (err?.http_code === 400) throw fail(400, "We couldn't read that photo. Please try another one.");
    throw fail(502, "We couldn't upload your photo. Please try again.");
  }
  await replace(userId, url);
  return url;
}

const removePhoto = (userId) => replace(userId, null);

module.exports = { setPhoto, removePhoto };
