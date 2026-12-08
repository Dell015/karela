import fs from "fs";
import { setup, as, admin, one, check, user } from "./lib.mjs";
import { BASE12 } from "./t12.mjs";

// 22_sector_gems.sql: sector Gems only for sectors won against the ghost.
// Loads 15 without its PostGIS block (as t15 does), then 19 and 22. Twice.
const db = await setup([...BASE12, "13_territory.sql", "14_finish_run.sql"]);
const sql15 = fs.readFileSync(new URL("../15_server_rewards.sql", import.meta.url), "utf8")
  .replace(/-- \[postgis\][\s\S]*?-- \[\/postgis\]/, "");
await db.exec(sql15);
const sql19 = fs.readFileSync(new URL("../19_lock_runs.sql", import.meta.url), "utf8");
await db.exec(sql19);
const sql22 = fs.readFileSync(new URL("../22_sector_gems.sql", import.meta.url), "utf8");
await db.exec(sql22);
await db.exec(sql22);
console.log("ran 15 (without PostGIS), 19, then 22 twice");

const A = "aaaaaaaa-0000-0000-0000-000000000001";
await user(db, A, { level: 1, xp: 0, gems: 0 });
const rid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const gems = async () => { await admin(db); return Number((await one(db, "select stats from profiles where id=$1", [A])).gems); };
const finish = "select finish_run(p_id => $1, p_meters => $2, p_seconds => $3, p_sectors_won => $4)";

await as(db, A);
let r = await one(db, finish, [rid(1), 2345, 900, 3]);
check(r.saved === true && r.sectors_won === 3 && r.gems === 15, "3 of 4 sectors won: 15 Gems", r);
check(await gems() === 15, "Gems added to the profile", await gems());

await as(db, A);
r = await one(db, finish, [rid(2), 1200, 600, 9]);
check(r.sectors_won === 2 && r.gems === 10, "claims beyond the distance are capped (1.2 km -> 2)", r);

await as(db, A);
r = await one(db, finish, [rid(3), 1500, 600, null]);
check(r.saved === true && r.sectors_won === 0 && r.gems === 0 && r.xp > 0, "no count sent (older app): XP, no sector Gems", r);

await as(db, A);
r = await one(db, "select finish_run($1, $2, $3)", [rid(4), 1000, 400]);
check(r.saved === true && r.gems === 0, "positional call without the new argument still works", r);

await as(db, A);
r = await one(db, finish, [rid(5), 1000, 400, -5]);
check(r.sectors_won === 0 && r.gems === 0, "a negative count pays nothing", r);

await admin(db);
check(
  (await one(db, "select count(*)::int from pg_proc where proname = 'finish_run'")) === 1,
  "only one finish_run left (old signature dropped)",
);
