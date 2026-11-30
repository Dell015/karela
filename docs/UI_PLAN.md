# Karela UI and motion plan

Direction: **gamified but clean.** It should feel like a game: levels, streaks and rewards that feel earned. It should look like a well-made iOS app: one clear action per screen, calm surfaces, and motion that feels physical.

---

## 1. Why an iPhone at 60 Hz feels smoother than a 120 Hz Android phone

It isn't the frame rate. It comes down to five things, and all of them can be done in React Native.

1. **No dropped frames.** A steady 60 fps feels smoother than a 120 fps that stutters. iOS runs animations on their own thread, so a busy app doesn't stall them. In Karela, every animation will run on the UI thread with Reanimated worklets, never through React re-renders. Only `transform` and `opacity` get animated, never `width`, `height`, `top` or `margin`, which force a layout pass every frame.
2. **Springs, not timed curves.** Apple moved almost all UI motion to springs (WWDC23, "Animate with springs"). A spring starts fast and settles slowly, which is the "fast to slow" feel you described. It never has a hard stop at the end.
3. **Interruptible motion that keeps its velocity.** If you tap again mid-animation, an iOS spring turns toward the new target at the speed it was already moving. It doesn't restart or jump. Reanimated springs do the same if every animation goes through `withSpring`.
4. **Your finger drives the motion.** Swipe back, drag a sheet, flick a card: the view follows the finger 1:1, and on release it continues at the finger's speed. Karela currently has `gestureEnabled: false` on every screen, which turns off the iOS swipe-back gesture. That's the single biggest reason it doesn't feel like an iPhone app.
5. **Instant feedback.** iOS responds to touch within about 100 ms: the button reacts the moment your finger lands, not when you lift it. Haptics confirm the actions that matter.

---

## 2. Motion system (one file: `styles/motion.ts`)

### 2.1 Spring tokens

The names follow Apple's presets. Bounce 0 is the default everywhere, and bounce only appears where something is meant to feel physical or rewarding.

| Token | Feel | Use | Reanimated config (to fine-tune on a device) |
| --- | --- | --- | --- |
| `press` | instant, firm | button and card press-in and release | `{ duration: 180, dampingRatio: 1 }` |
| `snappy` | quick, no overshoot | toggles, chips, tab indicator, small moves | `{ duration: 300, dampingRatio: 1 }` |
| `smooth` | calm | cards appearing, sheets, progress bars | `{ duration: 450, dampingRatio: 1 }` |
| `bouncy` | playful, slight overshoot | reward pop, level up, quest claimed, new badge | `{ duration: 500, dampingRatio: 0.7 }` |

Plain timing is only for colour and opacity crossfades (150 to 200 ms, ease-out), where a spring adds nothing.

### 2.2 Rules

- **Press feedback:** scale to 0.97 on press-in with `press`, and spring back on release. Cards scale to 0.98. No opacity flash.
- **Haptics:** light tap for selection (tabs, chips); medium for starting a run or submitting a report; a success pattern for claiming a reward or leveling up; a warning pattern for stop and delete. Never on scrolling or passive updates.
- **Tab switches are instant.** iOS tab bars swap content with no animation. The current 250 ms fade between Home, Quests and Squad makes the app feel slow. Only the dock's selection indicator moves, with `snappy`.
- **Pushing into detail uses the native stack.** It slides in from the right with the real iOS curve and parallax, and supports swipe back (turned on).
- **Sheets are native.** Report a problem, the item details in the Shop, and confirmations use native form sheets with detents (half and full height), dragged by the finger.
- **The Run summary rises from the Run button's area**, so it's clear where it came from.
- **List entrance:** only the first time a list loads, items fade and rise 8 pt with `smooth`, staggered 30 ms, and at most the first 6 items. Never on every visit, and never section by section down the page.
- **Numbers count up** (XP, Gems, km) with an ease-out over 600 ms when they change, not on every render.
- **Progress bars and rings fill with `smooth`.** On a claim, the bar fills, then the reward pops with `bouncy`, plus a success haptic.
- **Reduce Motion:** every spring respects the system setting (Reanimated does this by default). Moving entrances become 150 ms fades. The reward pop becomes a fade.
- **Loading:** no spinners for under 300 ms. Over that, show skeleton shapes in the real layout, with a slow shimmer (1.2 s), so the screen doesn't jump when data arrives.

### 2.3 What stops

- The fade between dock tabs.
- `gestureEnabled: false`.
- Pulsing, glowing or breathing elements that loop forever (the Report button pulse, background glows). One loop is allowed: the live run indicator.
- Animations started by re-rendering state every frame (the ghost marker, compass and timer are checked for this).

---

## 3. Visual system

### 3.1 What goes (the AI-made look)

| Pattern | Replace with |
| --- | --- |
| Lime-to-teal gradients on buttons and tiles | Solid lime for the one primary action. One gradient stays: the XP and level ring. |
| Coloured bar down the left edge of cards | Nothing. Hierarchy from type and spacing. |
| Icons in gradient squares (the arrow tile) | Plain icon, or the whole card is the tap target. |
| ALL CAPS labels (SCOUT) | Sentence case at a smaller size. |
| The same pill radius on everything | Radius tiers: 10 for controls, 16 for list groups, 24 for hero cards, full round only for small tags and the dock. |
| Empty gauges ("0% Warming Up") | An empty state that says what to do next, with a button. |
| A spinner with "Loading..." on a gradient K | A native splash (logo on the app background) fading straight into the first screen. |
| Arrow appended to buttons and link text | Clear verbs ("Start run", "Claim 120 XP"). |
| Placeholder boxes (the empty dashed card) | Removed. |

### 3.2 Colour roles (strict)

| Colour | Only for |
| --- | --- |
| Lime `#7CF205` | the primary action, progress, "done" |
| Gold `#FFD60A` | rewards: XP, Gems, levels, badges |
| Orange `#FF9F1C` | civic: reports, warnings |
| Coral `#FF4D6D` | stop, delete, danger |
| Aqua `#00F5D4` | the ghost and secondary data in charts |
| Green-black surfaces | everything else. Depth comes from lighter surfaces, not shadows. |

### 3.3 Type

Excon only, loaded at build time with the `expo-font` config plugin, so there's no flash of the system font. That also fixes Excon Medium never loading.

| Style | Size / line height | Weight |
| --- | --- | --- |
| Large title (top of each tab) | 32 / 38 | Black |
| Title | 22 / 28 | Bold |
| Headline (card titles) | 17 / 22 | Bold |
| Body | 15 / 21 | Regular |
| Callout | 13 / 18 | Medium |
| Caption | 11 / 14 | Medium |
| Stat (big numbers) | 40 / 44, tabular | Black |

The text respects the phone's larger-text setting, up to 1.3×.

### 3.4 Game layer, kept clean

- **One player header on Home:** level ring (the one gradient), XP to the next level, streak flame with its multiplier, and the Gem balance. Tapping the Gems opens the Shop.
- **Quests are a short list of rows**, each with a progress bar and the reward shown in gold. When a quest finishes, its row becomes a "Claim" button that pops.
- **Rewards get their moment:** claiming a quest, finishing a run, verifying a report and leveling up each get one short celebration (`bouncy` plus haptic). Nothing celebrates without a reason.

---

## 4. Navigation (removing the duplicates)

Today the same places can be reached from three spots: a right-side drawer, the dock, and buttons on Home. The map and the Run button lead to the same screen.

**New structure:**

- **Dock:** Home, Quests, **Run** (centre), Squad, You.
  - **You** holds the profile, progress charts, calendar, badges and settings (they were in the drawer).
  - **The Shop** opens from the Gem balance and from You. It doesn't need a tab.
  - **Ani** opens from her card on Home (a chat sheet).
- **The drawer is removed.**
- **Detail screens** (performance graph, territory map, privacy zones, your data, Scout Pass, Indoor, Customize Ani) push from the right with swipe back.
- **Run is a full-screen mode with no dock.** It ends with the summary sheet.

---

## 5. Screens covered

All of them, in batches. After each batch I run the type check, and you test on your iPhone and send screenshots.

| Batch | Screens and work |
| --- | --- |
| 1. Foundation | `motion.ts`, tokens, fonts at build time, native splash; shared parts: `PressableScale`, `Button`, `Card`, `ListGroup` / `ListRow`, `ScreenHeader`, `Tag`, `ProgressBar`, `ProgressRing`, `Stat`, `EmptyState`, `Skeleton`, `RewardPop`; new dock and navigation, drawer removed, swipe back on |
| 2. Home and Quests | Player header, today card, Ani card, quest rows with claim. Fixes: duplicate Day 1 quests, cut-off names, empty box, weather, Quest Log subtitle. |
| 3. Run | Map, HUD, ghost, civic report sheet, Resonance pill (no caps), pause and stop, summary sheet |
| 4. Social and Shop | Squad, Guild, Territory, territory map, Shop, Scout Pass |
| 5. You | Profile, progress charts, calendar, performance graph, badges, Ani chat, Indoor (no saving 1-second workouts, clear time format) |
| 6. The rest | Settings, Privacy Zones, Your data, login, signup, onboarding, Customize Ani |
| 7. Sweep | Consistency pass on every screen, a contrast check, the type check, lint, and an update to `docs/` |

---

## Sources

- Apple, [Animate with springs (WWDC23)](https://developer.apple.com/videos/play/wwdc2023/10158/) and [WWDC Notes summary](https://wwdcnotes.com/notes/wwdc23/10158)
- Software Mansion, [Reanimated 4.7.1 spring configs](https://app.unpkg.com/react-native-reanimated@4.7.1/files/src/animation/spring/springConfigs.ts) and [accessibility and Reduce Motion](https://docs.swmansion.com/react-native-reanimated/docs/guides/accessibility)
