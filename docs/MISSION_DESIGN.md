# Mission design: personal quests from templates, not daily AI calls

Status: **version 1 built 2026-12-10** (`supabase/32_quest_templates.sql`, Settings > Quests and health). Before this,
`QuestEngine.generateDailyQuests` asks Gemini (through the `ani` Edge Function)
for one quest per user per day, plus a system quest. At scale that's one paid
AI call per user per day, and the result can't be checked or tested.

## The idea in one line

A large **library of quest templates** with blanks (distance, time, pace,
place), and a **personal sizing rule** that fills the blanks for each user
from their own data. No AI is needed to make a quest. Ani can still *word* it
in her voice when AI is allowed, from a cache, but the numbers never come from
the AI.

## 1. The template library

Each template is a row: type, wording with blanks, which inputs it needs, and
when it's allowed. Types, with a few examples each:

| Type | Example (blanks in braces) |
| --- | --- |
| Distance | "Cover {km} km today, any pace." |
| Time on feet | "Keep moving for {min} minutes." |
| Pace | "Run {km} km at {kmh} km/h or faster." (speed quests, `29_`) |
| Ghost | "Beat your ghost for the last {min} minutes." |
| Consistency | "Move on {days} of the next 7 days." |
| Easy / recovery | "A gentle {min}-minute walk. Today is about showing up." |
| Explore | "Pass {landmark} on today's route." |
| Civic | "Check {n} hazards on your route: still there?" (Civic Quests) |
| Steps (after all-day movement) | "Reach {steps} steps today." |
| Squad | "Your squad moves {km} km together this week." |
| Indoor (bad weather) | "{min} minutes of indoor steps or stairs." |

Variety without repeats: about 10 wordings per type × the blanks × places
(landmarks, verified hazards, streets the user hasn't run) gives thousands of
distinct quests. Rule: the same template isn't used twice within 7 days.

## 1b. Daily, weekly and monthly do different jobs (decided 2026-12-10)

| | Job | What it looks like |
| --- | --- | --- |
| **Daily** | Just get the user moving. Simple and short. | One easy template with a small dynamic twist: "Walk 15 minutes", "1.5 km before 8 AM" on a hot day, "Pass the Buntun landmark", "Check one hazard on your way". Sized well under capacity so most days it gets done. Never the reason someone feels they failed. |
| **Weekly** | A bigger step, chosen from what's going on with the user this week. | Picked by situation, first match wins: **Coming back** (inactive 3+ days): a gentle restart, "Move on 3 days this week". **Almost there** (close to a level, a badge, a streak milestone, a territory lead): "Two more runs and your streak hits 14 days". **Push** (consistent and finishing quests): a little past their usual week, "Your longest run yet: {km} km". |
| **Monthly** | Real improvement. | One goal the user can look back on: a pace goal ("Run 3 km at {pace} by month end", from their AEDFM baseline), a distance goal (about 10% over last month), or a consistency goal (active on {n} days). Chosen from their own trend, never a fixed number. |

The daily quest is always the easiest of the three, so missing a weekly or
monthly goal never stops the habit.

## 2. Personal sizing (the "intensity" for each user)

One number per user: **capacity**, in the units each template needs (km,
minutes, km/h). It is worked out on the server from:

| Input | How it's used |
| --- | --- |
| Age, height, weight (BMI band) | Starting point for a new user, before there is any history. Higher BMI or older age → start with walking time, not distance or pace. |
| Self-reported fitness at sign-up | Starting point, adjusted quickly by real data. |
| The user's last 4 weeks | Typical session length and weekly km; the AEDFM model's baseline pace and fatigue time (`questInputs`, QA M5). This takes over from the starting point after 3 runs. |
| Consistency | Days active per week and the streak. Someone building a habit gets more, easier quests; someone consistent gets fewer, harder ones. |
| Quest success rate | Finished quests nudge capacity up, missed ones nudge it down (like a game's matchmaking rating), so quests settle where the user finishes most but not all. |
| Weekly increase limit | Weekly targets don't grow more than about 10% a week (a common running guideline, not a hard rule), to avoid injury. |
| Weather | From the weather tier and heat index: hot afternoon → shorter target, "go before 8 AM or after 5 PM", or an indoor quest. Storm tiers suspend outdoor quests. |
| Rest | After a hard day or 6 active days in a row, the next quest is an easy one. |

## 3. Difficulty the user chooses

A setting with four options, applied on top of capacity:
**Easy** (about 0.7×), **Normal** (1×), **Hard** (about 1.25×), **Surprise**
(random between Easy and Hard each day, with a small XP bonus). The
weekly-increase and health limits always apply, even on Hard.

## 4. Health conditions (the careful part) — decided 2026-12-10: go with this

Karela is not a medical app and must not diagnose or prescribe. So:

1. **Ask about limits, not diagnoses.** At sign-up (and any time in Settings),
   optional and skippable:
   - "Walking only, no running"
   - "Low impact (no fast pace)"
   - "Short sessions only (up to 15 minutes)"
   - "Heat makes me unwell"
   - "My doctor told me to limit exercise"
2. **A standard readiness check.** The PAR-Q+ (Physical Activity Readiness
   Questionnaire) is a widely used screening form. If someone answers yes to
   any of its first questions, Karela suggests talking to a doctor first and
   starts them on the gentlest settings (walking only, short sessions) until
   they change it.
3. **Each limit filters templates and caps the blanks.** "Walking only" removes
   pace and ghost-race templates and caps speed at a walking pace; "Heat" moves
   outdoor quests to cool hours and adds indoor ones; "Doctor said limit" caps
   time and blocks Hard.
4. **Privacy:** these are health data under RA 10173. Ask with a plain reason,
   store only the limits (not conditions), keep them out of anything other
   users can see, and let the user delete them. The sensitive-data consent
   rules from sign-up (`28_`) apply.
5. **Every quest can be skipped** without losing the streak, and Ani's text
   never says "you must".

## 5. Where it runs and what it costs

- The sizing rule and template pick run **on the server** (a database
  function), so targets and rewards can't be edited on the phone, and the
  same rules apply to everyone. Cost: nothing extra per day.
- **Ani's wording (optional):** when the user allows Gemini, Ani rewrites the
  week's quests in her voice once a week, or wording is picked from
  pre-written Ani lines per template. Either way, at most one AI call per user
  per week, not per day.
- Testable: sizing is a pure function, so it gets Jest and SQL tests like the
  ghost engine.

## 6. For the study

Quest difficulty affects how much people run. Both study arms must get quests
from the same rules, and the paper should describe the sizing rule.

## Version 1 (built 2026-12-10)

Defaults chosen while the questions below were open; each is one line to change:

- **No AI-made quests.** Each template is written in Ani's voice; no Gemini call to make quests. (`generateAniQuest` is removed.)
- **Difficulty:** Easy 0.7×, Normal, Hard 1.25×, Surprise (random 0.7 to 1.25×, +10% XP). Settings > Quests and health, or the link on Quests.
- **One of each:** 1 daily, 1 weekly, 1 monthly. First-week quests are unchanged and come first.
- **Readiness:** one question in Settings > Quests and health ("Has a doctor ever told you to limit physical activity, or do you get chest pain, faintness or dizziness when you're active?"). "Yes" means Easy at most, no pace quests, and a note to see a doctor. It's our own short question, not the official PAR-Q+ form; the team can swap in the PAR-Q+ questions later.
- **Health limits:** walking only, low impact, short sessions, heat, doctor's limit. Stored in `health_limits`, own row only, included in Download my data, deleted with the account.
- **Weekly "almost there"** covers streak milestones (7, 14, 30, 60, 100 days) only; level and territory milestones are a later addition.
- **What the server can track:** distance, pace (`29_`), number of runs or walks (streak type), civic checks. "Time on feet" and all-day steps wait for later.
- **Study:** both arms get quests from the same function.

## Questions for the team

1. Do we keep any AI-made quests at all, or only AI wording on top of
   templates?
2. Are the four difficulty options right (Easy, Normal, Hard, Surprise)?
3. ~~Which health limits do we offer?~~ Decided: the list in section 4.
4. ~~Do we add the PAR-Q+ screening at sign-up?~~ Decided: yes, optional.
5. How many quests a day and a week? Proposal: 1 daily, 1 weekly (picked by situation), 1 monthly.
6. Should Surprise pay more XP, and how much?
7. Does this need to be in the paper before the study starts?
