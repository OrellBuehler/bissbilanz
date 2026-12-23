# Programming: rules for a custom workout plan builder

> Research notes. Where they propose app behaviour, [README.md](../README.md) and [regulatory.md](../regulatory.md) win.

Evidence read up to December 2026. 58 studies, details and quotes in `../data/evidence.json`. "Convention" marks a number that is our own choice, not a study result.

## What the evidence says

**Volume.** More weekly sets build more muscle, with less gain per extra set. About 4 sets per muscle and week is where growth becomes measurable; single sets twice a week still brought gains [hermann2025], 5-10 gives most per set, and the 2026 ACSM position stand asks for at least 10 [pelland2026, currier2026-acsm]. The band borders come from the authors' preprint of the same paper, because the final article is paywalled. Trials that raise volume in trained people disagree: +120% sets gave nothing extra [camargo2026], adding sets every second week helped a little [enes2025-sets]. Strength needs far less, about 2 direct heavy sets per lift and session [remmert2026].

**Counting sets.** Direct = 1, indirect = 0.5 fits the data best, but the authors themselves call the 0.5 not empirically derived [pelland2026, remmert2026].

**Frequency and split.** With equal weekly volume, studies find no difference between full body and split routines, though small differences cannot be ruled out [ramoscampo2024-b]. Two days per lift helps strength [pelland2026]. More than about 11 fractional sets per muscle in one session adds no detectable size gain [remmert2026], which is the only good reason for a second day.

**Load.** Size grows with nearly any load, strength needs at least 80% of 1RM [currier2023, currier2026-acsm]. Very light sets only work close to failure [lasevicius2022].

**Effort.** Contested. One meta-regression finds more size closer to failure [robinson2024], another meta-analysis finds no need for failure [grgic2022-failure]. Aiming for 0-3 reps in reserve satisfies both. Two small direct trials found the same growth at failure and at 1-3 reps in reserve [refalo2024, vasconcelos2026]. On average people have about one rep more left than they think, a single guess can be off by several, and it gets worse above 12 reps [halperin2022].

**Rest, tempo, range.** Beyond 90 seconds there is no detectable size benefit [singer2024]. For strength an older review favours more than 2 minutes in trained lifters [grgic2018-rest], the ACSM stand sees no consistent effect, and the newest review calls it uncertain [men2026]. The 180 s default for strength is a convention. Supersets of opposite muscles save time at similar results [zhang2025-superset]. Lengthened partials did about as well as full range in the largest trial (n=297), though it did not pass its strict preset equivalence test [gschneidner2025].

**Order and selection.** The first lift gains most strength; size does not care [nunes2021]. Machines equal free weights [currier2026-acsm]. Compound lifts leave gaps: the leg press grew the rectus femoris by 1%, the knee extension by 13% [kinoshita2026]. Planned variation helps, random variation can hurt [kassiano2022-variation].

**Progression.** Adding reps or adding load works equally well [plotkin2022, chaves2024]. Without any progression beginners still grow, but less: about half as much in one trial [kassiano2026-po], about four fifths in another, where the gap opened only once the sets had become easy [ferrari2026]. Periodization may add a little strength and nothing for size [moesgaard2022]; the ACSM stand is not convinced. A week off mid-block brought nothing, and leg strength possibly rose a little less [coleman2024]. One weekly session with one set per exercise keeps gains for months at the same load [spiering2021]. With one short session a week, strength was nearly flat after 1-2 years, so plateaus are normal [steele2023-longterm].

**Estimated 1RM.** Use at most 10 reps, best about 5 [reynolds2006]. Real 1RM tests vary by about 4% [grgic2020-1rm], so two single values must differ by about 12% to be a sure change (our calculation).

**Health, age, sex.** WHO: all major muscles on 2 or more days [who2020]. Lowest mortality at 30-60 minutes a week in one analysis [momma2022] and 90-119 in a newer, larger one [zhang2026-mortality]; both observational. Women and men gain the same relative size [refalo2025-sex]. Over 60, low volume is enough for function and size [radaelli2025].

**Cardio and injuries.** Cardio does not reduce size or maximal strength; explosive strength drops slightly [schumann2022]. Same day: lift first for leg strength [eddens2018]. Lifters had 1.9 injuries per 1,000 hours [naderi2026]. Spike data exist only for running [frandsen2025], and the acute:chronic ratio is methodologically disputed [impellizzeri2020-acwr].

## Defaults by goal

| Rule                                    | Hypertrophy                                       | Strength                     | General health                  | Time-poor                            | Certainty                        |
| --------------------------------------- | ------------------------------------------------- | ---------------------------- | ------------------------------- | ------------------------------------ | -------------------------------- |
| Weekly sets per muscle (indirect = 0.5) | 10-20, start 10                                   | 4-10                         | 4-10                            | 4                                    | moderate                         |
| Heavy sets per main lift and week       | -                                                 | 4-9                          | -                               | -                                    | moderate                         |
| Days per muscle or lift                 | 1+, 2 if >11 sets                                 | 2-3                          | 2                               | 1-2                                  | high (size), moderate (strength) |
| Sets per muscle per session             | hint above 11                                     | 2-3 per main lift            | hint above 11                   | 1-3                                  | low                              |
| Reps                                    | 6-15 (5-30 allowed)                               | 1-6                          | 8-15                            | 6-15                                 | high                             |
| Load                                    | about 30-85% 1RM                                  | at least 80%                 | moderate                        | moderate                             | high                             |
| Reps in reserve                         | 0-3                                               | 1-4                          | 2-3                             | 0-2                                  | contested                        |
| Rest                                    | 90 s, compounds 120 s                             | 180 s                        | 60-120 s                        | 60-90 s or supersets                 | moderate                         |
| Tempo and range                         | controlled, full                                  | controlled, full             | controlled, full                | controlled, full                     | moderate                         |
| Order                                   | free, priority muscle first if wanted             | main lift first              | free                            | compounds first                      | moderate                         |
| Selection                               | compounds + isolation for gaps                    | main lifts + accessories     | push, pull, knee, hip           | 1 leg press or squat, 1 push, 1 pull | moderate                         |
| Progression                             | reps, then load                                   | load, reps second            | reps, then load                 | reps, then load                      | moderate                         |
| Periodization                           | none                                              | optional heavy/medium days   | none                            | none                                 | contested                        |
| Deload                                  | offered when performance drops                    | same                         | none                            | none                                 | low                              |
| Maintenance                             | 1 session, 1-2 sets per exercise, same load       | same                         | same, 60+: 2 sessions, 2-3 sets | same                                 | moderate                         |
| Warm-up                                 | 1-2 lighter sets of the first exercise per muscle | 2-4 ramp sets for main lifts | 1 lighter set                   | 1 lighter set                        | low, convention                  |
| Cardio                                  | any order                                         | lift first or 3 h apart      | plus 150-300 min a week         | any order                            | moderate                         |
| Sudden jump note                        | neutral, own threshold                            | same                         | same                            | same                                 | low                              |

## Which plan checks hold up

Fine to show, each with its source: weekly sets per muscle, days per main lift, sets per session, movement patterns covered, load fits goal, main lift early, estimated time. False precision: a 0-100 plan score, muscle recovery in percent, predicted kilos of muscle, push:pull ratio targets, injury risk. The best studied balance ratio, hamstring to quadriceps, hardly predicts injury [kellis2023].

**Rating effort.** An effort scale tied to the reps left (RPE 8 = 2 left) follows bar speed well in trained people and beginners [zourdos2016, ormsbee2019]. It is most accurate close to failure [zourdos2021]. Choosing weights by effort was not clearly better than fixed percentages [hickmott2022, huang2025-autoreg].

**Changing the goal.** Three heavy weeks before five muscle-building weeks gave slightly more of both in one small trial [carvalho2021]. No order of phases is proven best.

## What popular apps get wrong

- Fixed MEV/MAV/MRV numbers per muscle. No ceiling has been shown, and two trials that claimed one were retracted (PMID 30779716, 31188644).
- "8-12 reps for growth, 15+ for toning."
- Forced deloads every 4-6 weeks.
- Estimated 1RM from sets of 15 or 20.
- Workload ratios and red risk zones for lifting.
- "Stretch-mediated" bonuses for lengthened partials.
- One split sold as best.

## Gaps

- No study validates a plan score, a load-spike rule or a push:pull ratio for lifters.
- No trial tests light weeks over many months, or volume above 30 sets with enough people.
- Session length itself has not been tested; time estimates use our own assumptions.
- Best rep ranges per exercise, the true weight of indirect sets, and data for women over 40 are thin.
- Warm-up evidence is a few small acute studies.
- Long-term adherence data come from an app company [conti2026] and are observational. Consistency in the first 28 days was the best predictor; about 10% of beginners were still active after a year.
