// End-to-end tests against a real MySQL/MariaDB server.
// They create and drop their own database, so point them at a server, not at your data:
//   TEST_DB_HOST=127.0.0.1 TEST_DB_USER=root TEST_DB_PASSWORD=... npm test
// Without TEST_DB_HOST every test here is skipped.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const skip = !process.env.TEST_DB_HOST && "TEST_DB_HOST not set (needs MySQL)";
const DB = `rental_test_${process.pid}`;
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
let server, base, db, admin;
const uploadsDir = path.join(__dirname, "..", "uploads");
const uploads = () => (fs.existsSync(uploadsDir) ? fs.readdirSync(uploadsDir) : []);
let uploadsBefore = [];

const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

// Tiny browser: keeps the session cookie, never follows redirects.
function client() {
  let cookie = "";
  const send = async (method, url, body) => {
    const res = await fetch(base + url, {
      method,
      redirect: "manual",
      headers: cookie ? { cookie } : {},
      body: body && !(body instanceof FormData) ? new URLSearchParams(body) : body,
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, to: res.headers.get("location"), text: await res.text() };
  };
  return {
    get: (u) => send("GET", u),
    post: (u, b = {}) => send("POST", u, b),
    cookie: () => cookie,
  };
}

async function member(email, userType) {
  const c = client();
  const signup = await c.post("/signup", {
    firstName: "Test", lastName: "User", email, password: "Passw0rd!",
    confirmPassword: "Passw0rd!", userType, terms: "on",
  });
  assert.equal(signup.to, "/login");
  assert.equal((await c.post("/login", { email, password: "Passw0rd!" })).to, "/");
  return c;
}

const listing = (over = {}) => {
  const f = new FormData();
  const fields = { houseName: "Canal View", price: "100", location: "Lahore", rating: "4.5", description: "Two rooms", ...over };
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  f.append("photo", new Blob([PNG], { type: "image/png" }), over.file || "house.png");
  return f;
};

let host, guest, other, homeId;

before(async () => {
  if (skip) return;
  uploadsBefore = uploads();
  Object.assign(process.env, {
    DB_HOST: process.env.TEST_DB_HOST,
    DB_PORT: process.env.TEST_DB_PORT || "3306",
    DB_USER: process.env.TEST_DB_USER || "root",
    DB_PASSWORD: process.env.TEST_DB_PASSWORD || "",
    DB_NAME: DB,
    SESSION_SECRET: "test-only",
  });
  admin = await require("mysql2/promise").createConnection({
    host: process.env.DB_HOST, port: process.env.DB_PORT,
    user: process.env.DB_USER, password: process.env.DB_PASSWORD, multipleStatements: true,
  });
  const schema = fs.readFileSync(path.join(__dirname, "..", "database.sql"), "utf8");
  await admin.query(schema.replaceAll("Airbnb project", DB));
  const app = require("../app");
  db = require("../utils/databaseUtil");
  server = await new Promise((ok) => { const s = app.listen(0, () => ok(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
  host = await member("host@example.com", "host");
  guest = await member("guest@example.com", "guest");
  other = await member("other@example.com", "guest");
  assert.equal((await host.post("/host/add-home", listing())).to, "/host/host-home-list");
  homeId = (await db.query("SELECT id FROM homes"))[0][0].id;
});

after(async () => {
  if (skip) return;
  server?.close();
  await db?.end();
  await admin?.query(`DROP DATABASE IF EXISTS \`${DB}\``);
  await admin?.end();
  for (const f of uploads()) if (!uploadsBefore.includes(f)) fs.unlinkSync(path.join(uploadsDir, f));
});

const bookings = async () => (await db.query("SELECT * FROM bookings ORDER BY booking_id"))[0];
const book = (c, from, to) =>
  c.post("/reserve", { homeId, check_in_date: from, check_out_date: to });

test("every page renders for a guest and for a host", { skip }, async () => {
  for (const u of ["/", "/homes", `/homes/${homeId}`, `/reserve/${homeId}`, "/bookings", "/favourites"])
    assert.equal((await guest.get(u)).status, 200, u);
  for (const u of ["/host/add-home", "/host/host-home-list", "/host/reservations", `/host/edit-home/${homeId}?editing=true`])
    assert.equal((await host.get(u)).status, 200, u);
});

test("booking charges nights x price", { skip }, async () => {
  assert.equal((await book(guest, day(10), day(13))).to, "/bookings");
  const [b] = await bookings();
  assert.equal(Number(b.total_price), 300);
});

test("only the guest who made a booking can cancel it", { skip }, async () => {
  const id = (await bookings())[0].booking_id;
  await client().post(`/cancel-booking/${id}`);
  assert.equal((await bookings())[0].status, "confirmed", "logged-out visitor");
  await other.post(`/cancel-booking/${id}`);
  assert.equal((await bookings())[0].status, "confirmed", "another guest");
  await guest.post(`/cancel-booking/${id}`);
  assert.equal((await bookings())[0].status, "cancelled", "its own guest");
});

test("missing, malformed, reversed and past dates are refused", { skip }, async () => {
  const n = (await bookings()).length;
  for (const [a, b] of [["", ""], ["abc", "def"], [day(9), day(8)], [day(9), day(9)], [day(-9), day(-5)], ["2099-02-31", "2099-03-05"]])
    assert.equal((await book(guest, a, b)).status, 400, `${a} to ${b}`);
  assert.equal((await bookings()).length, n);
});

test("ten people booking the same dates at once leave exactly one booking", { skip }, async () => {
  await Promise.all(Array.from({ length: 10 }, (_, i) => book(i % 2 ? guest : other, day(30), day(32))));
  const live = (await bookings()).filter((b) => b.status !== "cancelled");
  assert.equal(live.length, 1);
});

test("back-to-back stays are allowed", { skip }, async () => {
  assert.equal((await book(guest, day(32), day(33))).to, "/bookings");
});

test("favourites send logged-out visitors to login instead of crashing", { skip }, async () => {
  assert.equal((await client().get("/favourites")).to, "/login");
  assert.equal((await client().post("/favourites", { id: homeId })).to, "/login");
  assert.equal((await client().post(`/favourites/delete/${homeId}`)).to, "/login");
  assert.equal((await guest.post("/favourites", { id: homeId })).to, "/favourites");
});

test("only hosts can upload, and an upload can never be served as a web page", { skip }, async () => {
  const n = uploads().length;
  await client().post("/login", listing());
  await guest.post("/host/add-home", listing());
  assert.equal(uploads().length, n, "nothing stored for visitors or guests");
  await host.post("/host/add-home", listing({ houseName: "Trick", file: "page.html" }));
  const [[home]] = await db.query("SELECT photo FROM homes WHERE houseName = 'Trick'");
  assert.match(home.photo, /\.png$/);
});

test("a host cannot edit or delete another host's home", { skip }, async () => {
  const rival = await member("rival@example.com", "host");
  await rival.post("/host/edit-home", listing({ id: homeId, houseName: "Hijacked" }));
  await rival.post(`/host/delete-home/${homeId}`);
  const [[home]] = await db.query("SELECT houseName FROM homes WHERE id = ?", [homeId]);
  assert.equal(home.houseName, "Canal View");
});

test("logging in issues a new session id", { skip }, async () => {
  const c = client();
  await c.post("/login", { email: "guest@example.com", password: "Passw0rd!" });
  const first = c.cookie();
  await c.post("/login", { email: "guest@example.com", password: "Passw0rd!" });
  assert.notEqual(c.cookie(), first);
});

test("login does not reveal whether an email is registered", { skip }, async () => {
  const wrong = await client().post("/login", { email: "guest@example.com", password: "nope" });
  const unknown = await client().post("/login", { email: "nobody@example.com", password: "nope" });
  assert.equal(wrong.status, 422);
  assert.equal(wrong.text.replaceAll("guest@example.com", ""), unknown.text.replaceAll("nobody@example.com", ""));
});
