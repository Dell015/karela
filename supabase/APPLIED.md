# What is live on the app's Supabase project

Project: **karela** (`dozlbqfiizhsjkccspds`). This file says which SQL files in
this folder have been run there, so nobody runs one twice or skips one (QA M-14).
Update it every time you run a file.

Files `schema.sql` to `14_` were run by hand in the SQL editor, so Supabase
has no migration record for them. They were checked on **2026-12-06** by
looking for something each file creates.

| File | Live | How it was checked |
| --- | --- | --- |
| `schema.sql` | Yes | `handle_new_user` exists |
| `02_realtime_and_history.sql` | Yes, assumed | later files depend on it |
| `03_civic_engine.sql` | Yes | `submit_civic_report` exists |
| `04_civic_fixes_and_storage.sql` | Yes | `civic-photos` bucket exists |
| `05_lock_down_civic.sql` | Yes, assumed | not checked directly |
| `06_schedule_decay.sql` | Yes | cron job `karela-civic-decay` exists |
| `07_close_stats_hole.sql` | Yes, assumed | not checked directly |
| `08_account_deletion.sql` | Yes | `delete_my_account` exists |
| `09_profile_pictures.sql` | Yes | `avatars` bucket exists |
| `10_streak_protection_and_shop.sql` | Yes | `settle_streak` exists |
| `11_squads.sql` | Yes | `karela_squad_rules` exists |
| `12_guilds.sql` | Yes | `karela_guild_rules` exists |
| `13_territory.sql` | Yes | `landmarks`, `territory_visits` exist |
| `14_finish_run.sql` | Yes | `finish_run` exists |
| `15_server_rewards.sql` | Yes | migration record 2026-12-01 |
| `16_indoor_sessions.sql` | Yes | migration record 2026-12-01 |
| `17_one_onboarding_quest.sql` | Yes | migration record 2026-12-01 |
| `18_civic_anti_farming.sql` | Yes | migration record 2026-12-06 (live copy also revokes `karela_civic_rules()` from public and anon) |
| `19_lock_runs.sql` | Yes | migration record 2026-12-06 |
| `20_lock_missions.sql` | Yes | migration record 2026-12-06 |
| `21_civic_privacy.sql` | Yes | migration record 2026-12-09; checked bucket, policies and column grants as a signed-in user |
| `22_sector_gems.sql` | Yes | migration record 2026-12-09; one `finish_run` left, sector cap and old-app call tested in a rolled-back transaction |
| `23_edge_calls.sql` | Yes | migration record 2026-12-09 |
| `24_study_log.sql` | Yes | migration record 2026-12-09 (16 SQL checks in `tests/t24.mjs`) |
| `25_offline_civic_reports.sql` | Yes | migration record 2026-12-09; offline report, retry, same-day duplicate, 4-day-old and old-app call tested in a rolled-back transaction |
| `26_groups_and_cleanups.sql` | Yes | migration record 2026-12-09; 17 checks (listing, search, plan, join/leave, cancel, refusals, table closed to users) in a rolled-back transaction |
| `27_reconfirm_limits.sql` | Yes | migration record 2026-12-10; 12 checks in a rolled-back transaction first; nightly prune job `karela-prune-reconfirms` |
| `28_signup_consent.sql` | Yes | migration record 2026-12-10; 4 sign-up cases (both ticked, Gemini declined, old app, age 15) in a rolled-back transaction first |
| `29_speed_quests.sql` | Yes | migration record 2026-12-10; slow run, fast run and pace caps checked in a rolled-back transaction first |
| `30_civic_photo_required.sql` | Yes | migration record 2026-12-10; 5 photo cases checked in a rolled-back transaction first |
| `31_leadership_cooldown.sql` | Yes | run by the owner in the SQL Editor 2026-12-10; column, trigger, rule and function checked live; 4 cases tested in a rolled-back transaction first |
| `32_quest_templates.sql` | Not yet | normal user, hard + walking-only + short-sessions user, repeat call, and privacy of limits checked in a rolled-back transaction 2026-12-10 |

Edge Functions deployed 2026-12-09: `ani`, `weather` (from `supabase/functions/`, JWT required). Secrets they need: `GEMINI_API_KEY`, `OPENWEATHER_API_KEY`.

`landmarks_tuguegarao.sql` is seed data for `landmarks`. `demo/` and `tests/`
are not migrations.

There is also a live migration `fix_increment_stats_xp_floor` (2026-09-14)
with no file in this folder.
