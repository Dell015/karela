import fs from "fs";
import { setup, as, admin, one, check, expectErr, user } from "./lib.mjs";
import { BASE12 } from "./t12.mjs";

// 24_study_log.sql: study groups, run starts, kept runs and their segments.
const db = await setup([...BASE12, "13_territory.sql", "14_finish_run.sql"]);
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
await db.exec(read("15_server_rewards.sql").replace(/-- \[postgis\][\s\S]*?-- \[\/postgis\]/, ""));
await db.exec(read("19_lock_runs.sql"));
await db.exec(read("22_sector_gems.sql"));
await db.exec(read("24_study_log.sql"));
await db.exec(read("24_study_log.sql"));
console.log("ran 15 (without PostGIS), 19, 22, then 24 twice");

const A = "aaaaaaaa-0000-0000-0000-000000000001"; // control
const B = "bbbbbbbb-0000-0000-0000-000000000002"; // experimental, week 1
const C = "cccccccc-0000-0000-0000-000000000003"; // experimental, week 3
const D = "dddddddd-0000-0000-0000-000000000004"; // not enrolled
for (const u of [A, B, C, D]) await user(db, u, { level: 1, xp: 0, gems: 0 });
await admin(db);
await db.query(`insert into study_participants (user_id, arm, start_date) values
  ($1, 'static', karela_today() - 20), ($2, 'adaptive', karela_today() - 3), ($3, 'adaptive', karela_today() - 14)`, [A, B, C]);

const mode = async (u) => { await as(db, u); return one(db, "select get_my_study()"); };
let m = await mode(A);
check(m.enrolled === true && m.ghost_mode === "static" && !("arm" in m), "control: static Ghost, arm not shown", m);
m = await mode(B);
check(m.ghost_mode === "static", "experimental, week 1: static Ghost", m);
m = await mode(C);
check(m.ghost_mode === "normal", "experimental, from day 15: normal rules", m);
m = await mode(D);
check(m.enrolled === false && m.ghost_mode === "normal", "not enrolled: normal rules", m);

await as(db, B);
await expectErr(db, "select * from study_participants", /permission denied/, "users can't read the participant list");
await expectErr(db, "select * from run_segments", /permission denied/, "users can't read segments directly");

// Run started, then kept with segments.
const rid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
await as(db, B);
check(await one(db, "select log_run_start($1, now() - interval '20 minutes')", [rid(1)]) === true, "start logged");
await one(db, "select log_run_start($1, now() - interval '20 minutes')", [rid(1)]);
await one(db, "select log_run_start($1, now() - interval '5 minutes')", [rid(2)]); // started, discarded

await expectErr(db, "select log_run_kept($1, 'adaptive', '[]')", /run_not_saved/, "can't keep a run finish_run hasn't saved", [rid(1)]);
await one(db, "select finish_run(p_id => $1, p_meters => 2400, p_seconds => 900)", [rid(1)]);
const segs = [
  { idx: 0, start_s: 0, end_s: 60, meters: 170, actual_mps: 2.83, predicted_mps: 2.9 },
  { idx: 1, start_s: 60, end_s: 120, meters: 165, actual_mps: 2.75, predicted_mps: 2.9 },
  { idx: 2, start_s: 120, end_s: 180, meters: 99999, actual_mps: 1666, predicted_mps: 2.9 }, // nonsense: dropped
];
check(await one(db, "select log_run_kept($1, 'adaptive', $2)", [rid(1), JSON.stringify(segs)]) === 2, "2 valid segments stored, nonsense dropped");
check(await one(db, "select log_run_kept($1, 'adaptive', $2)", [rid(1), JSON.stringify(segs)]) === 0, "sending again stores nothing twice");

await admin(db);
const sr = (await db.query("select * from study_runs where user_id = $1 order by started_at", [B])).rows;
check(sr.length === 2 && sr[0].kept_at && sr[0].ghost_type === "adaptive" && !sr[1].kept_at, "2 started, 1 kept: completion 50%", sr.map(r => [!!r.kept_at, r.ghost_type]));

// Kept with no logged start (old app): the start is worked out.
await as(db, B);
await one(db, "select finish_run(p_id => $1, p_meters => 1000, p_seconds => 400)", [rid(3)]);
await one(db, "select log_run_kept($1, null, '[]')", [rid(3)]);
await admin(db);
check(await one(db, "select count(*)::int from study_runs where run_id = $1 and kept_at is not null and ghost_type is null", [rid(3)]) === 1, "kept without a logged start: row made, Ghost off");

// Someone else's run can't be kept.
await as(db, D);
await expectErr(db, "select log_run_kept($1, 'adaptive', '[]')", /run_not_saved/, "can't log another user's run", [rid(1)]);

// Ghost history comes back for the owner only, without coordinates.
await as(db, B);
const h = await one(db, "select get_my_ghost_history(28)");
check(h.length === 1 && h[0].segments.length === 2 && Number(h[0].distance) === 2400 && !JSON.stringify(h).match(/lat|lon/), "own history: 1 run, 2 segments, no coordinates", h);
await as(db, D);
check((await one(db, "select get_my_ghost_history(28)")).length === 0, "another user's history is empty");

await as(db, null);
await expectErr(db, "select get_my_study()", /permission denied|Sign in/, "logged out: refused");
