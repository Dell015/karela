# Karela Health Tracker: plan

Date: 2026-10-15. Status: plan only, nothing built.

Health is an optional part of Karela where people log their gym progress and the nutrients they often skip: protein, fiber and a short list of vitamins. It is off until the user turns it on. Version 1 keeps everything on the phone and has no rewards.

## 1. Rules for every version

If a later idea breaks one of these, the idea changes, not the rule.

- **Optional and private.** Off by default. Nobody in a squad or guild sees any of it.
- **No calories on screen, no weight-loss goals, no deadlines.** These are the features most likely to harm people with eating disorders.
- **No XP for hitting numbers.** Rewarding a target pushes people to over-eat or under-eat. At most there is a small streak for logging.
- **Suggest, never diagnose.** The app says "Focus: iron", never "you are low in iron". Only a blood test can say that.
- **Every nutrient number has a source and a date.** No number is typed in from memory.
- **Nothing goes to Google Gemini** unless the user opts in for that specific thing. Version 1 sends nothing.
- **Every new health table is covered by "download my data" and "delete my data"**, because Settings already promises both.

## 2. Version 1: Body and Food tracker

A private log with two tabs, Body and Food. It is the base that versions 2 and 3 need, so it ships first and alone.

| Part | What the user can do | Notes |
| --- | --- | --- |
| Body weight | Add a weight for a day, see it on a line over time | One entry a day. Server range for body stats is 20 to 300 kg. |
| Exercises | Log sets, reps and weight for each exercise | The user builds their own list. No templates, they look like advice. |
| Personal records | See the best set for each exercise | Worked out on the phone from the logged sets. |
| Weekly frequency | See sessions per week | Counts Indoor workouts and logged exercises. |
| Protein and fiber | Add grams for the day, see the day against a reference | Quick add (type the grams) first. Food search once the food list is ready. |
| Vitamins | Add a food, or tick "took my multivitamin" | Short list of 5 to 6 (see open decisions). Shown as low, okay or high, not false precision. |
| Water | Tap to add a glass | Cheap to build. Optional, drop it if scope grows. |

**Screens.** Health home (today at a glance), Body, Food, Add food, and a first-run consent screen. The Indoor workout screen gets one link to Health after saving.

**Storage.** Phone only, in the same SQLite database as runs and Indoor sessions, in new tables for weight, sets and food entries. Nothing is synced to the account in version 1, so no server migration is needed.

**Left out of version 1.** Calories, progress photos, body fat, medication, blood pressure, blood sugar, cycle tracking, weight goals.

## 3. Version 2: Focuses and food missions

Needs version 1 first, because the missions read the user's own logs.

**Focuses.** A focus is something the user chooses to pay attention to, for example iron, vitamin D, omega-3, calcium, B12, fiber or protein.

- The user picks up to 3, or accepts a suggestion with one tap. Nothing is added silently.
- A suggestion comes from plain logged data, for example "fiber under your reference on 5 of the last 7 days".
- Focuses are private. They are not shown on the avatar profile or to squads and guilds. If the user wants to show one, that is an opt-in, and only positive ones.

**Food missions.** Occasional, generated from the user's focuses.

- Example: "Eat something rich in iron today. Examples: kangkong, tofu, pork liver."
- The food examples must come from the permitted food data (section 5).
- The user taps "I ate this". An optional photo stays on the phone as a food diary. It is never checked or sent anywhere.
- The reward is small and fixed, paid by the server with a daily cap, the same way Indoor XP works. It pays for doing the mission, never for reaching a nutrient number.
- A server function and a migration are needed, to be drafted and tested like `16_indoor_sessions.sql`.

**Gym link.** General tips from the workout log, for example "You trained legs 4 times this week. Protein and sleep help recovery." Never a diagnosis.

## 4. Version 3: Ani suggestions

- After the user mentions something (tired legs, low energy), Ani can offer: "Want to add an iron focus?" The user must tap to accept.
- Ani never writes a tag herself, never names a condition or a deficiency, never gives a dose, and says to see a professional if something keeps happening.
- Chat already goes to Google Gemini, which the signup consent covers. Health talk makes it more sensitive, so the consent text must name it before this ships.
- Ask a lawyer first. Personalised suggestions may count as profiling under the Data Privacy Act (section 6).

## 5. Food data and sources

This is the hardest part. Filipino dishes such as adobo, sinigang and tapsilog are rarely in global databases.

| Source | What it gives | Catch |
| --- | --- | --- |
| [FNRI Philippine Food Composition Tables](https://i.fnri.dost.gov.ph/fct/library) | About 1,600 Philippine foods with energy and nutrients | Copyright FNRI/DOST. The page states no terms, licence or download option. Write to FNRI for permission before using any of it. |
| USDA FoodData Central | Large general database | From my knowledge it is public domain, verify before use. Thin on Filipino dishes. |
| Open Food Facts | Packaged foods and barcodes | From my knowledge it has attribution and share-alike conditions, verify what that means for the app. |
| Our own curated list | About 100 common Filipino foods | Built only from sources we are allowed to use. Each number records its source and date. |

Rules:

- Start with about 100 foods and 5 to 6 vitamins. Each vitamin needs a trusted value for every food, so a long vitamin list is not realistic.
- Daily reference values must name their source. Check the Philippine dietary reference intakes from DOST-FNRI before using any number. Do not use values from memory.
- Never scrape the FNRI site.

## 6. Privacy and legal

I am not a lawyer. These are points to confirm with one before launch.

- **Health data is sensitive personal information** under the Data Privacy Act (RA 10173). Sensitive information needs specific consent, so the signup checkbox is not enough. The tracker needs its own consent screen the first time it is turned on.
- **Registration with the National Privacy Commission.** [NPC Circular 2022-04](https://privacy.gov.ph/wp-content/uploads/2023/05/Circular-2022-04.pdf) says a data processing system must be registered if the organisation has 250 or more employees, **or** processes sensitive personal information of 1,000 or more people, **or** its processing is likely to risk people's rights. Automated decision-making or profiling must be registered in all cases. Karela is far below 250 employees, but 1,000 users with health data crosses the second line, and body stats may already count.
- **Gemini.** Sending food or body logs to Google is a separate disclosure and needs its own consent. Version 1 sends none.
- **Medical claims.** The app must not claim to diagnose a deficiency, treat anything or recommend doses. Ani already says she is not a doctor and the tracker says the same. For supplement wording, check the Philippine rules with a lawyer first.
- **Deletion and export.** Settings promises to export and delete everything. Any new health table must be included, or the promise becomes false.
- **Minors.** `MIN_AGE = 13` is still a placeholder. For the nutrition half I suggest a higher limit.
- **Partners.** An LGU agreement may include data-sharing terms. Keep health data out of anything shared with a partner and say so in writing.

## 7. Safety and wording

| Do not say | Say instead |
| --- | --- |
| "You are low in iron" | "Focus: iron. Here are foods that have it." |
| "You are deficient" | "Ani suggests trying" |
| "You failed your protein goal" | Show the day neutrally. No red, no failure state. |
| "Take 500 mg of..." | Nothing. No doses, ever. |
| "Lose weight by..." | Nothing. No weight-loss goals. |

- Every health screen carries a short "not medical advice" line.
- A "pause tracking" switch is always one tap away, and turning the feature off keeps the data until the user deletes it.
- Under-18s get the Body tab only (proposal, needs the owner's decision).
- Streaks, if any, reward logging, never the numbers logged.

## 8. Build order and where each part runs

| Phase | What ships | Depends on | Runs on |
| --- | --- | --- | --- |
| 0. Before any code | FNRI permission request sent. Lawyer questions asked. Owner decisions made (section 9). | Nothing | People |
| 1. Version 1 | Body tab, Food tab with quick add, consent screen, export and delete coverage | Phase 0 for the consent text. Food search waits on the food list. | Phone only |
| 2. Version 2 | Focuses, food missions, server-paid mission reward | Version 1 in use. Food list. A new migration, tested and run on the app database. | Phone and server |
| 3. Version 3 | Ani suggestions | Version 2. Lawyer review of profiling. Gemini consent update. | Phone, server, Gemini |

Each phase ends with a device test and a short note in `docs/`.

## 9. Open decisions and next steps

Decisions for the owner:

- [ ] Which 5 to 6 vitamins? My suggestion: vitamin D, B12, iron, calcium, vitamin C, and maybe potassium.
- [ ] Is water in version 1?
- [ ] Age limit for the nutrition half (suggested: higher than 13)?
- [ ] Is the Health name final?
- [ ] Does this appear in the concept note as a planned feature after launch?

Next steps:

- [ ] Send FNRI a written request about reusing the food composition data, and ask for the raw table.
- [ ] Take the legal points in section 6 to a lawyer.
- [ ] Build the first 100-food list once permission arrives.
- [ ] Draft version 1 screens and the SQLite tables.

Sources: [FNRI PhilFCT](https://i.fnri.dost.gov.ph/fct/library), [NPC Circular 2022-04](https://privacy.gov.ph/wp-content/uploads/2023/05/Circular-2022-04.pdf)
