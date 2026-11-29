import fs from "fs";
import { setup, as, admin, q, one, expectErr, check, user } from "./lib.mjs";
import { BASE12 } from "./t12.mjs";

// 16 sits on top of 15 (karela_award). 15 is loaded without its PostGIS block,
// as in t15. 16 is loaded twice: re-runnable.
const db = await setup([...BASE12, "13_territory.sql", "14_finish_run.sql"]);
const sql15 = fs.readFileSync(new URL("../15_server_rewards.sql", import.meta.url), "utf8")
  .replace(/-- \[postgis\][\s\S]*?-- \[\/postgis\]/, "");
await db.exec(sql15);
const sql16 = fs.readFileSync(new URL("../16_indoor_sessions.sql", import.meta.url), "utf8");
await db.exec(sql16);
await db.exec(sql16);
console.log("ran 16_indoor_sessions.sql twice");

const A = "aaaaaaaa-0000-0000-0000-000000000001";
const B = "bbbbbbbb-0000-0000-0000-000000000002";
await user(db, A, { xp: 900, level: 1, gems: 5 });
await user(db, B, { xp: 0, level: 1, gems: 0 });
const stats = async (id) => { await admin(db); return one(db, "select stats from profiles where id=$1", [id]); };
const sid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const fin = "select finish_indoor_session($1, $2, $3, $4, $5, $6)";

await as(db, A);
let r = await one(db, fin, [sid(1), "strength", 1800, 3, null, ago(31)]);
check(r.saved === true && r.xp === 90, "30 min at effort 3 pays 90 XP", r);
let s = await stats(A);
check(Number(s.level) === 1 && Number(s.xp) === 990, "XP added to the profile (900 + 90)", { level: s.level, xp: s.xp });
check(Number(s.gems) === 5, "no Gems from indoor", s.gems);

await as(db, A);
r = await one(db, fin, [sid(1), "strength", 1800, 3, null, ago(31)]);
check(r.saved === false, "same id again saves nothing", r);
s = await stats(A);
check(Number(s.level) === 1 && Number(s.xp) === 990, "and pays nothing twice", { level: s.level, xp: s.xp });

r = await one(db, fin, [sid(2), "class", 180, 3, null, ago(4)]);
check(r.saved === true && r.xp === 0, "3 minutes is saved but not paid", r);

r = await one(db, fin, [sid(3), "cardio", 90 * 60, 5, null, ago(95)]);
check(r.saved === true && r.xp === 110, "90 min capped at 60, then at the 200 a day limit (90 + 110)", r);
r = await one(db, fin, [sid(4), "cardio", 1800, 3, null, ago(31)]);
check(r.saved === true && r.xp === 0, "past the daily limit pays 0", r);

r = await one(db, fin, [sid(5), "treadmill", 1800, 99, 5400.7, ago(31)]);
const row = (await q(db, "select effort, distance_m, xp_earned from indoor_sessions where id=$1", [sid(5)]))[0];
check(row && row.effort === null && row.distance_m === 5400, "bad effort ignored, distance kept and floored", row);

await expectErr(db, fin, /Unknown workout type/, "unknown type refused", [sid(6), "swimming", 600, 3, null, ago(11)]);
await expectErr(db, fin, /impossible numbers/, "negative time refused", [sid(7), "strength", -5, 3, null, ago(11)]);

// time can't be longer than the time since it started
await as(db, B);
r = await one(db, fin, [sid(8), "strength", 3600, 3, null, ago(10)]);
check(r.saved === true && r.seconds <= 660 && r.xp <= 33, "10 min since start can't claim 60", r);
// old sessions are saved but not paid
r = await one(db, fin, [sid(9), "strength", 1800, 3, null, new Date(Date.now() - 10 * 864e5).toISOString()]);
check(r.saved === true && r.xp === 0, "10 days old: saved, not paid", r);

// privacy and permissions
await as(db, B);
check((await q(db, "select id from indoor_sessions")).every((x) => x.id === sid(8) || x.id === sid(9)) , "a user only sees their own");
await expectErr(db, "insert into indoor_sessions (id,user_id,type,seconds,started_at) values ($1,$2,'strength',60,now())", /permission denied|row-level/, "no direct insert", [sid(10), B]);
await expectErr(db, "update indoor_sessions set xp_earned = 9999", /permission denied/, "no direct update");
await as(db, null);
await expectErr(db, fin, /permission denied|Sign in/, "signed-out can't call it", [sid(11), "strength", 600, 3, null, ago(11)]);
console.log("done");
