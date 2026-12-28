// Profile photos: own photo only, images only, old photo cleaned up.
const request = require("supertest");
const { app, db, authHeader } = require("../helpers/testApp");
const { routeQueries, callsMatching } = require("../helpers/sqlRouter");
const cloudinary = require("../../config/cloudinary");

jest.mock("../../config/cloudinary", () => ({ uploader: { upload_stream: jest.fn() }, deleteAssetByUrl: jest.fn() }));

const NEW = "https://res.cloudinary.com/x/image/upload/v2/fixer/avatars/new.jpg";
const OLD = "https://res.cloudinary.com/x/image/upload/v1/fixer/avatars/old.jpg";
const cloudinarySays = (error, result) =>
  cloudinary.uploader.upload_stream.mockImplementation((_options, done) => ({ end: () => done(error, result) }));
const send = (file = "me.jpg", contentType = "image/jpeg") =>
  request(app).put("/api/users/me/avatar").set("Authorization", authHeader({ id: 7 })).attach("avatar", Buffer.from("photo"), { filename: file, contentType });
const noColumn = () => Object.assign(new Error("Unknown column 'avatar_url'"), { code: "ER_BAD_FIELD_ERROR" });

beforeEach(() => {
  db.__reset();
  jest.clearAllMocks();
  jest.spyOn(console, "error").mockImplementation(() => {});
  cloudinarySays(null, { secure_url: NEW });
  routeQueries(db.query, [
    [/SELECT avatar_url FROM users/, [[{ avatar_url: OLD }]]],
    [/UPDATE users SET avatar_url/, [{ affectedRows: 1 }]],
  ]);
});
afterEach(() => console.error.mockRestore());

it("saves the signed-in person's photo and removes the old one", async () => {
  const res = await send();
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ avatar_url: NEW });
  expect(callsMatching(db.query, /UPDATE users SET avatar_url/)[0][1]).toEqual([NEW, 7]);
  expect(cloudinary.uploader.upload_stream.mock.calls[0][0]).toMatchObject({ resource_type: "image", format: "jpg" });
  expect(cloudinary.deleteAssetByUrl).toHaveBeenCalledWith(OLD);
});

it("removes a photo", async () => {
  const res = await request(app).delete("/api/users/me/avatar").set("Authorization", authHeader({ id: 7 }));
  expect(res.body).toEqual({ avatar_url: null });
  expect(callsMatching(db.query, /UPDATE users SET avatar_url/)[0][1]).toEqual([null, 7]);
  expect(cloudinary.deleteAssetByUrl).toHaveBeenCalledWith(OLD);
});

it("needs a session, a file, and an image", async () => {
  expect((await request(app).put("/api/users/me/avatar")).status).toBe(401);
  expect((await request(app).put("/api/users/me/avatar").set("Authorization", authHeader())).status).toBe(400);
  expect((await send("virus.svg", "image/svg+xml")).status).toBe(400);
  expect(cloudinary.uploader.upload_stream).not.toHaveBeenCalled();
});

it("says so when the file isn't really a photo, and keeps the old one", async () => {
  cloudinarySays({ http_code: 400, message: "Invalid image file" });
  const res = await send();
  expect(res.status).toBe(400);
  expect(res.body.message).toMatch(/couldn't read that photo/);
  expect(callsMatching(db.query, /UPDATE users/)).toHaveLength(0);
});

it("before the migration: no crash, and the unused upload is cleaned up", async () => {
  db.query.mockRejectedValue(noColumn());
  const res = await send();
  expect(res.status).toBe(503);
  expect(cloudinary.deleteAssetByUrl).toHaveBeenCalledWith(NEW);
});

it("before the migration: signed-in people can still load their account", async () => {
  db.query.mockImplementation(async (sql) => {
    if (/avatar_url/.test(sql)) throw noColumn();
    return [[{ id: 7, first_name: "Ada" }]];
  });
  const res = await request(app).get("/api/users/me").set("Authorization", authHeader({ id: 7 }));
  expect(res.status).toBe(200);
  expect(res.body.first_name).toBe("Ada");
});
