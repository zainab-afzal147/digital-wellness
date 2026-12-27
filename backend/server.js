import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { Sequelize, DataTypes, Op } from "sequelize";
import crypto from "node:crypto";
import path from "node:path";
import dotenv from "dotenv";
dotenv.config();
const prod = process.env.NODE_ENV === "production";
const db = new Sequelize(process.env.DATABASE_URL, { logging: false, dialectOptions: { ssl: true } });
const { STRING, INTEGER, FLOAT, BOOLEAN, DATE } = DataTypes;
const need = (type, validate) => ({ type, allowNull: false, validate });
const User = db.define("user", { name: need(STRING), email: { ...need(STRING), unique: true }, password: need(STRING), pin: STRING,
  age: INTEGER, gender: STRING, wake: { type: STRING, defaultValue: "06:30" }, focusMinutes: { type: INTEGER, defaultValue: 25 } });
const child = (name, fields) => {
  const Model = db.define(name, fields);
  User.hasMany(Model, { foreignKey: { name: "uid", allowNull: false }, onDelete: "CASCADE" });
  return Model;
};
const Session = child("session", { token: { ...need(STRING), unique: true }, expires: need(DATE) });
const Goal = child("goal", { title: need(STRING, { len: [2, 80] }), category: STRING, completed: BOOLEAN });
const Focus = child("focus", { minutes: need(INTEGER, { min: 1, max: 240 }) });
const Sleep = child("sleep", { bedtime: need(STRING), wakeTime: need(STRING), hours: need(FLOAT, { min: 0.5, max: 24 }) });
const Pref = child("pref", { name: need(STRING, { len: [1, 60] }), lockedUntil: DATE });
await db.sync();

const app = express(), dir = import.meta.dirname;
app.set("view engine", "ejs"); app.set("views", path.join(dir, "views"));
app.use(helmet(), cors({ origin: process.env.CLIENT_ORIGIN || "http://localhost:5173", credentials: true }), express.json(), cookieParser());

const wrap = fn => (req, res, next) => fn(req, res, next).catch(next);
const fail = (res, code, message) => res.status(code).json({ message });
const limit = max => { const hits = new Map(); return (req, res, next) => {
  const now = Date.now(), recent = (hits.get(req.ip) || []).filter(t => now - t < 60000);
  hits.set(req.ip, [...recent, now]);
  recent.length >= max ? fail(res, 429, "Too many attempts. Wait a minute.") : next(); }; };
const auth = wrap(async (req, res, next) => {
  const session = await Session.findOne({ where: { token: String(req.cookies.sid || ""), expires: { [Op.gt]: new Date() } } });
  if (!session) return fail(res, 401, "Please log in again.");
  req.uid = session.uid; next();
});
const cookie = { httpOnly: true, sameSite: "strict", secure: prod };
const publicUser = ({ name, email, age, gender, wake, focusMinutes, pin }) => ({ hasPin: Boolean(pin), name, email, age, gender, wake, focusMinutes });
const signIn = async (res, user, code = 200) => {
  const token = crypto.randomBytes(32).toString("hex"), maxAge = 86400000;
  await Session.create({ token, uid: user.id, expires: Date.now() + maxAge });
  res.cookie("sid", token, { ...cookie, maxAge }).status(code).json({ user: publicUser(user) });
};
const hash = (p, salt = crypto.randomBytes(16).toString("hex")) => salt + ":" + crypto.scryptSync(p, salt, 64).toString("hex");

const matches = (value, stored) => hash(String(value || ""), stored.split(":")[0]) === stored;
app.put("/api/pin", limit(5), auth, wrap(async (req, res) => {
  const user = await User.findByPk(req.uid), pin = String(req.body.pin || "");
  if (!matches(req.body.password, user.password)) return fail(res, 403, "Account password is incorrect.");
  if (pin && !/^\d{4,6}$/.test(pin)) return fail(res, 400, "PIN must be 4 to 6 digits.");
  await user.update({ pin: pin ? hash(pin) : null });
  res.json({ user: publicUser(user) });
}));
app.post("/api/auth/register", limit(10), wrap(async (req, res) => {
  const name = String(req.body.name || "").trim(), email = String(req.body.email || "").trim().toLowerCase(), password = String(req.body.password || "");
  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(res, 400, "Enter a valid name and email.");
  if (!/^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(password)) return fail(res, 400, "Password needs 8+ characters with a letter and a number.");
  if (await User.findOne({ where: { email } })) return fail(res, 409, "This email is already registered.");
  await signIn(res, await User.create({ name, email, password: hash(password) }), 201);
}));
app.post("/api/auth/login", limit(10), wrap(async (req, res) => {
  const user = await User.findOne({ where: { email: String(req.body.email || "").trim().toLowerCase() } });
  if (!user || hash(String(req.body.password || ""), user.password.split(":")[0]) !== user.password) return fail(res, 401, "Email or password is incorrect.");
  await signIn(res, user);
}));
app.post("/api/auth/logout", auth, wrap(async (req, res) => {
  await Session.destroy({ where: { token: req.cookies.sid } });
  res.clearCookie("sid", cookie).json({ success: true });
}));
app.get("/api/me", auth, wrap(async (req, res) => res.json({ user: publicUser(await User.findByPk(req.uid)) })));
app.put("/api/me", auth, wrap(async (req, res) => {
  const { name, gender, wake } = req.body, age = Number(req.body.age), focusMinutes = Number(req.body.focusMinutes);
  if (String(name || "").trim().length < 2 || !Number.isInteger(age) || age < 6 || age > 100 || !/^([01]\d|2[0-3]):[0-5]\d$/.test(wake) || !(focusMinutes >= 1 && focusMinutes <= 240))
    return fail(res, 400, "Check name, age (6-100), wake time and focus minutes (1-240).");
  const user = await User.findByPk(req.uid);
  await user.update({ name: String(name).trim(), gender: String(gender || ""), age, wake, focusMinutes });
  res.json({ user: publicUser(user) });
}));

// REST resources: list and create share one factory
const resource = (url, Model, pick) => {
  app.get(url, auth, wrap(async (req, res) => res.json(await Model.findAll({ where: { uid: req.uid }, order: [["id", "DESC"]], limit: 500 }))));
  app.post(url, auth, wrap(async (req, res) => res.status(201).json(await Model.create({ ...pick(req.body), uid: req.uid }))));
};
resource("/api/goals", Goal, b => ({ title: String(b.title || "").trim(), category: String(b.category), completed: false }));
resource("/api/focus", Focus, b => ({ minutes: b.minutes }));
resource("/api/sleep", Sleep, b => ({ bedtime: String(b.bedtime), wakeTime: String(b.wakeTime), hours: b.hours }));
resource("/api/blocker", Pref, b => ({ name: String(b.name || "").trim() }));

const mine = req => ({ where: { id: req.params.id, uid: req.uid } });
app.patch("/api/goals/:id", auth, wrap(async (req, res) => {
  const [count] = await Goal.update({ completed: Boolean(req.body.completed) }, mine(req));
  count ? res.json({ success: true }) : fail(res, 404, "Goal not found.");
}));
app.delete("/api/goals/:id", auth, wrap(async (req, res) => { await Goal.destroy(mine(req)); res.json({ success: true }); }));
app.patch("/api/blocker/:id", auth, wrap(async (req, res) => {
  const minutes = Number(req.body.minutes), item = await Pref.findOne(mine(req));
  if (!item) return fail(res, 404, "Item not found.");
  if (!(minutes >= 1 && minutes <= 10080)) return fail(res, 400, "Lock time must be 1 minute to 7 days.");
  if (item.lockedUntil > Date.now()) return fail(res, 423, "Already locked.");
  item.lockedUntil = Date.now() + minutes * 60000;
  res.json(await item.save());
}));
app.delete("/api/blocker/:id", auth, wrap(async (req, res) => {
  const item = await Pref.findOne(mine(req));
  const user = await User.findByPk(req.uid);
  if (user.pin && !matches(req.body?.pin, user.pin)) return fail(res, 403, "Strict mode: enter the correct PIN.");
  if (item?.lockedUntil > Date.now()) return fail(res, 423, "This item is locked until its timer ends.");
  await item?.destroy(); res.json({ success: true });
}));

// Server-side template response
app.get("/report", auth, wrap(async (req, res) => {
  const [user, goals, focus, sleep] = await Promise.all([User.findByPk(req.uid), ...[Goal, Focus, Sleep].map(M => M.findAll({ where: { uid: req.uid } }))]);
  res.render("report", { user, goals, minutes: focus.reduce((a, f) => a + f.minutes, 0), sleep });
}));

if (prod) {
  const dist = path.join(dir, "../frontend/dist");
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (req, res) => res.sendFile(path.join(dist, "index.html")));
}
app.use((err, req, res, next) => fail(res, ["SequelizeValidationError", "SequelizeDatabaseError"].includes(err.name) ? 400 : 500, "Request could not be completed."));
app.listen(process.env.PORT || 5000, () => console.log("API running"));
