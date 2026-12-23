# Workout module: product and data research

> Research notes. Where they propose app behaviour, [README.md](../README.md) and [regulatory.md](../regulatory.md) win.

Checked 2026-12-23. "Counted" = from the downloaded files. Items marked (unverified) could not be read at the source.

## 1. Recommendation

- **Exercise data:** our own catalogue of about 200 exercises with stable ids and our own muscle map, started from **free-exercise-db** text (public domain). Write the German ourselves. Use wger and RepDB only to find gaps.
- **Pictures:** **Open Exercise Art** (CC BY-SA 4.0 line art, recolourable), kept in a separate folder with credits.
- **Muscle map:** react-native-body-highlighter for mock-ups. For the product, **muscle-body-map** (MIT, 28 muscles) if split shoulders, hip abductors and rotator cuff should be visible.
- **Tendon content:** nothing open exists; write and draw it.

## 2. Exercise databases

| Source                                                                 | Size                                         | Languages and fields                                         | Licence                                                                                                                                                                                                                                                 | Use it?                                                                                          |
| ---------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| [free-exercise-db](https://github.com/yuhonas/free-exercise-db)        | 897 (counted): 584 strength, 121 stretching  | English; 17 muscles, primary and secondary, equipment, steps | Text: "[free and unencumbered software released into the public domain](https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/LICENSE)". Images: "[Do not assume they are public domain](https://github.com/yuhonas/free-exercise-db#readme)" | **Text yes, images no**                                                                          |
| [wger](https://wger.de/api/v2/exerciseinfo/)                           | 988 (counted)                                | English 988, German 638; 15 muscles; 290 with images         | Per entry (counted): 830 CC BY-SA 4.0, 132 CC BY-SA 3.0, 26 CC0. [App code is AGPL](https://raw.githubusercontent.com/wger-project/wger/master/README.md)                                                                                               | Yes, with credit per entry; adapted text stays CC BY-SA                                          |
| [RepDB free tier](https://github.com/sergei-argutin/exercise-dataset)  | 708 (counted), all illustrated, 88 stretches | English, German, Spanish; 32 muscles                         | [Own licence](https://raw.githubusercontent.com/sergei-argutin/exercise-dataset/main/LICENSE-DATA.md): free in apps, visible credit, "No redistribution as a dataset"                                                                                   | Only with written permission: our repository is public and our API and MCP would expose the list |
| [Open Exercise Art](https://github.com/AlexMollard/Open-Exercise-Art)  | 562 drawings (counted), 12 stretches         | SVG in `currentColor`; no muscle data                        | CC BY-SA 4.0; [AI-generated, human-reviewed](https://github.com/AlexMollard/Open-Exercise-Art/blob/main/PROVENANCE.md)                                                                                                                                  | **Yes, pictures**                                                                                |
| [Workout Guide](https://github.com/bryllim/workout-guide)              | 302 exercises, 3 frames each                 | SVG                                                          | Code MIT, art CC BY-SA 4.0, based on Everkinetic                                                                                                                                                                                                        | Backup                                                                                           |
| [exercises-dataset](https://github.com/hasaneyldrm/exercises-dataset)  | 1,324                                        | 10 languages, no German                                      | Text MIT; media: "[cloning this repo is not a license](https://github.com/hasaneyldrm/exercises-dataset/blob/main/NOTICE.md)"                                                                                                                           | No                                                                                               |
| [ExerciseDB / AscendAPI](https://docs.ascendapi.com/guides/caching.md) | 1,500 in the free API                        | API                                                          | Storing data "only permitted if your current plan explicitly allows it"                                                                                                                                                                                 | No, breaks offline use                                                                           |
| [MuscleWiki](https://api.musclewiki.com/api-terms)                     | 1,900+                                       | API, includes German                                         | Text cache up to 30 days; no stored video or body maps                                                                                                                                                                                                  | No                                                                                               |
| Wikidata, Wikimedia                                                    | not usable as a catalogue                    | labels only                                                  | (unverified: Commons refused our requests)                                                                                                                                                                                                              | No                                                                                               |

**Quality problems (counted)**

- free-exercise-db: "shoulders" is one muscle; 272 entries lack secondary muscles; Nordic curl, Copenhagen plank, Bulgarian split squat, heel drop and hangboard are missing.
- wger: 160 entries have no primary muscle, 229 no equipment; no forearms, adductors, abductors, rotator cuff or spinal erectors; user entries include duplicates.
- RepDB: 135 of 708 German names equal the English ones, and some German is clumsy.

**Licence fit with our PolyForm Noncommercial code**

- Public domain text: no conditions.
- CC BY-SA files may sit beside our code: "[CC licenses do not require the collection or the compilation itself to be made available under an SA license](https://creativecommons.org/faq/)". They must stay under CC BY-SA themselves, so exclude the folder from the PolyForm notice, credit authors, and publish edited drawings under the same licence.
- **App stores:** CC BY-SA forbids applying "[any Effective Technological Measures](https://creativecommons.org/licenses/by-sa/4.0/legalcode.en)" if that restricts recipients' rights. Whether store encryption counts is not settled in the sources read. Offering the same files openly on the web lowers the risk but is not legal clearance. Avoiding it entirely means own or commissioned drawings.
- wger's AGPL covers its code, not its exercise entries.

## 3. Muscle maps

All are vector paths, so one exported JSON can feed Svelte, SwiftUI and Compose.

| Set                                                                                                 | Licence                       | Detail                                                                                                                                        | Figures                   |
| --------------------------------------------------------------------------------------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| [react-native-body-highlighter 3.2.0](https://github.com/HichamELBSI/react-native-body-highlighter) | MIT                           | about 17 muscle slugs; no lats, shoulders not split                                                                                           | male, female; front, back |
| [muscle-body-map 0.1.2](https://github.com/hawkbt/muscle-body-map)                                  | MIT                           | **28 muscles**: three deltoids, three chest parts, lats, rhomboids, rotator cuff, gluteus medius, abductors, adductors, hip flexors, tibialis | one neutral figure        |
| [body-muscles 1.0.0](https://github.com/vulovix/body-muscles)                                       | Apache-2.0, has a NOTICE file | finest: about 89 left/right regions, such as soleus and quadratus lumborum; no rhomboids or rotator cuff                                      | one figure, angular look  |
| [MuscleMap](https://github.com/melihcolpan/MuscleMap)                                               | MIT                           | 22 muscles plus sub-groups, German names                                                                                                      | male, female; Swift only  |

So finer open sets do exist. Of the muscle groups proposed in `../data/muscles-map.json`, react-native-body-highlighter cannot draw upper chest, the three deltoids, lats, rotator cuff, gluteus medius or hip flexors separately; muscle-body-map draws all of these but has no neck. I rendered the first three: react-native-body-highlighter looks best; muscle-body-map is a young package (first published 2026-11-30). wger's and [MuscleWiki's](https://musclewiki.com/terms) maps are not suitable (licence not stated separately; proprietary).

## 4. Stretch and tendon media

- Stretches: free-exercise-db 121 (text), RepDB 88 (in-app only), wger 63, Open Exercise Art 12.
- Tendons: "Spanish squat", "heel drop", "decline squat" and "hangboard" return nothing in free-exercise-db, wger, RepDB or Open Exercise Art. Nordic curl and Copenhagen plank exist in the last three. Plan for 15-25 own entries.

## 5. Health platforms

| Platform               | Can                                                                                                                                                                                                                                                                                    | Cannot                                                                                                                                                                                                                  |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Apple HealthKit        | Store the workout and its type, split it into [activities with free metadata](https://developer.apple.com/documentation/healthkit/hkworkoutactivity), save an [effort score](https://developer.apple.com/documentation/healthkit/hkquantitytypeidentifier/workouteffortscore) (iOS 18) | **No set, rep or load type.** The [change list](https://developer.apple.com/documentation/updates/healthkit) for June 2026 adds only workout zones and menopause data                                                   |
| Apple WorkoutKit       | Custom workouts with [time, distance, energy or open goals](https://developer.apple.com/documentation/workoutkit/workoutgoal)                                                                                                                                                          | No rep or weight goal: useful for timed holds, not strength plans                                                                                                                                                       |
| Android Health Connect | [ExerciseSegment](https://developer.android.com/reference/kotlin/androidx/health/connect/client/records/ExerciseSegment) holds repetitions, **weight, set index and RPE**                                                                                                              | These fields are only in [1.2.0 alphas](https://developer.android.com/jetpack/androidx/releases/health-connect); stable is 1.1.0. We already build on 1.2.0-alpha06. Few exercise types: no calf raise, no tendon types |
| Health Connect plans   | [Planned sessions](https://developer.android.com/health-and-fitness/health-connect/features/training-plans) with reps, weight, RPE and AMRAP targets                                                                                                                                   | Needs a feature check per device                                                                                                                                                                                        |
| Wear OS                | [Rep counting](https://developer.android.com/reference/kotlin/androidx/health/services/client/data/DataType) as an optional [device capability](https://developer.android.com/health-and-fitness/health-services/compatibility)                                                        | Not guaranteed; Pixel Watch support (unverified)                                                                                                                                                                        |

**Consequence:** our database is the source of truth. Write full sets to Health Connect and session, duration and effort to Apple Health.

New competitor: Fitness+ now has [personalised strength plans with sets, reps and load](https://www.apple.com/ae/newsroom/2026/12/stay-active-in-the-new-year-with-apple-watch-and-fitness-plus/).

**Import**

- Strong: [CSV export](https://help.strongapp.io/article/235-export-workout-data); it cannot be re-imported into Strong.
- Hevy: CSV with title, exercise, set index, set type, weight, reps and RPE, known from [a third-party importer](https://glama.ai/mcp/servers/@ndeast/hevy-history-mcp) (unverified officially); the [API](https://api.hevyapp.com/docs) needs Hevy Pro.
- Strava: skip. Data may be shown [only to that user](https://www.strava.com/legal/api), and [use in "any AI Application"](https://www.strava.com/legal/api_policy) is banned, which rules out our MCP and chat.

## 6. Prior art

Ratings: US App Store, 2026-12-23. Complaints: my reading of recent reviews with three stars or fewer (683 of 2,843 across 13 apps, Bend included).

| App                                                                | Rating (count) | Does well                                                                                                                                                   | Complaints                                       |
| ------------------------------------------------------------------ | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| [Hevy](https://apps.apple.com/us/app/id1458862350)                 | 4.92 (110,526) | Fast logging, [sets per muscle and 7-day body graph](https://www.hevyapp.com/features/sets-per-muscle-group-per-week/)                                      | Watch disconnects                                |
| [Strong](https://apps.apple.com/us/app/id464254577)                | 4.86 (108,579) | Simple templates                                                                                                                                            | Watch sync loses sets; exact-word search         |
| [Fitbod](https://apps.apple.com/us/app/id1041517543)               | 4.81 (293,070) | Recovery 0-100% per muscle ([help page](https://help.fitbod.me/hc/en-us/articles/360006269014-Muscle-Recovery), search excerpt only)                        | Overwrites own plans; odd weights; billing       |
| [Boostcamp](https://apps.apple.com/us/app/id1529354455)            | 4.85 (11,538)  | [Counts a bench set as 1 chest and 0.5 triceps](https://www.boostcamp.app/features/muscle-tracker), compares periods                                        | Paywalls, slow                                   |
| [MacroFactor Workouts](https://apps.apple.com/us/app/id6737156524) | 4.84 (5,300)   | [Rule-based progression](https://macrofactorapp.com/workouts/), [sets and volume per muscle](https://help.macrofactorapp.com/en/articles/280-muscle-groups) | Too complex, many taps; last session hard to see |
| [JEFIT](https://apps.apple.com/us/app/id449810000)                 | 4.76 (47,844)  | [Recovery map with time per muscle](https://www.jefit.com/features/muscle-recovery)                                                                         | Features moved behind paywall; duplicates        |
| [Alpha Progression](https://apps.apple.com/us/app/id1462277793)    | 4.92 (2,402)   | Weight, reps, RIR quickly; plan generator                                                                                                                   | Data loss                                        |
| [StrengthLog](https://apps.apple.com/us/app/id1434229662)          | 4.85 (3,860)   | Muscle heat map for any period                                                                                                                              | Template limit                                   |
| [Liftoff](https://apps.apple.com/us/app/id6448081563)              | 4.82 (107,795) | Ranks, medals                                                                                                                                               | Trial billing, overstimulating                   |
| [Caliber](https://apps.apple.com/us/app/id1482405410)              | 4.85 (7,892)   | Strength balance                                                                                                                                            | Opaque score                                     |
| [RP Hypertrophy](https://apps.apple.com/us/app/id1555614554)       | 4.42 (370)     | Soreness feedback steers volume                                                                                                                             | Price, rigid weeks, interrupting questions       |
| [Crimpd](https://apps.apple.com/us/app/id1252333138)               | 4.57 (101)     | Hangboard timer                                                                                                                                             | Cannot log own hangs                             |
| [wger](https://apps.apple.com/us/app/id6502226792)                 | 3.75 (4)       | Open source                                                                                                                                                 | n/a                                              |
| [GymGoal](https://apps.apple.com/us/app/id571824492)               | 4.75 (1,145)   | Shows neglected muscles                                                                                                                                     | n/a                                              |
| [StretchIt](https://apps.apple.com/us/app/id1124278517)            | 4.77 (15,194)  | Guided stretch classes                                                                                                                                      | reviews not read                                 |

Keyword count in those 683 reviews (rough, overlapping): billing 27%, bugs or lost data 16%, wrong recommendations 13%, watch or health sync 12%, too complicated 6%.

**Nutrition link:** MacroFactor shares weight and habits between its two apps, but training does not change its nutrition coaching ([review](https://gainframe.app/blog/macrofactor-workouts-review/)). One app with both is our opening.

## 7. Patterns to copy

1. Last session's weight and reps prefilled: one tap confirms a set.
2. Save every set at once, offline: lost workouts are a top complaint.
3. RIR optional, one tap: useful, but never blocks logging.
4. Edit everything: reorder days, swap exercises, log past sessions.
5. "Swap" offers exercises with the same muscles and available equipment.
6. Weekly sets per muscle, direct and indirect shown separately.
7. Body map tied to a list; the list carries the numbers and works for screen readers.
8. Neglected muscles as "last trained 16 days ago", not a score.
9. Recovery as an estimate with its reason; never locks a workout.
10. Suggested next weight with a one-line reason; the user accepts.
11. After a miss, the plan waits: the best of 54 gym programmes rewarded returning ([Milkman 2021](https://doi.org/10.1038/s41586-021-04128-4)).
12. Search with synonyms in both languages.
13. Rest and hold timer that runs on the lock screen: needed for tendon holds.

## 8. Patterns to avoid

1. Opaque scores: users distrust drops they cannot explain.
2. Changing the user's plan silently.
3. Day streaks, ranks, medals: small effects that fade ([Mazeas 2022](https://doi.org/10.2196/26779)); some streak runners ran injured ([Ingalls 2026](https://doi.org/10.1371/journal.pone.0317254)).
4. Questions after every exercise: ask once at the end.
5. Online-only logging.
6. Food compensation messages: tracking is linked to eating disorder symptoms ([Simpson 2017](https://doi.org/10.1016/j.eatbeh.2017.02.002)), although a one-month trial in low-risk women found no harm ([Hahn 2021](https://doi.org/10.1016/j.jand.2021.06.311)).

Studies on workout apps: `../data/evidence.json` (12 studies).
