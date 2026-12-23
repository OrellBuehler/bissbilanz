# Recovery between sessions

> Research notes. Where they propose app behaviour, [README.md](../README.md) and [regulatory.md](../regulatory.md) win.

67 studies checked against Europe PMC; 32 carry the app rules (`key: true` in `../data/evidence.json`). The model below is a proposal and has not been tested as a whole.

## What the evidence says

**Hours.** After a hard session a muscle usually needs one to three days, after many sets to failure four or more. All of this comes from groups of about 10 to 26 trained people. Six bench sets: bar speed at 24 h was -3% after failure and +2% with 3 reps in reserve (RIR); at 48 h there was no difference [refalo2023]. Three squat sets stopped early left no loss from 6 h on [cornejodaza2024]. Eight bench sets to failure needed up to 96 h, and repeated reps even longer [ferreira2017-bench]. Studies disagree: five 10RM squat sets were recovered at 24 h in one [kotikangas2025]; after four sets to failure, squat speed was still about 9% down for up to 72 h in another [belcher2019].

**What makes it longer.** Failure [moranavarro2017, vieira2022], more sets, and above all anything new. Beginners were still weaker four days after eight curl sets [flores2011]. The same work two weeks later did far less damage in every muscle [chen2019], and protection lasts at least six months [nosaka2001]. One trial saw no recovery benefit from stopping short [mangine2022].

**Muscle size.** There is no support for "legs 72 h, arms 24 h". Arms and chest suffered more than legs in untrained men [chen2019]; the lower body suffered more in trained people [margoni2025]; squat, bench and deadlift were similar [belcher2019].

**Training early is allowed.** Three days in a row gave the same gains as spaced days in two small RCTs [yang2018, dasilvacarvalho2018], and repeating a hard bout did not add damage [nosaka2002-repeat]. Frequency hardly matters for growth at equal volume [pelland2026].

**Markers.** Soreness correlates below 0.32 with lost strength [nosaka2002-doms]. A 0-10 self-rating tracks a person's own recovery (r about 0.8), but the same number means something else in someone else [tolusso2022]. Rest days steered by heart-rate variability did not beat a fixed 48 h [deoliveira2019]. The same bout left some people at 82% of their strength and others at 42% [damas2016-cluster].

**Sleep.** After a short night maximal strength changes by about 3%, which is not significant; sets with many reps may suffer more [craven2022, knowles2018]. The often quoted 7.6% pools skill tasks and whole nights without sleep. On a diet, 5.5 h instead of 8.5 h cost more lean mass (2.4 vs 1.5 kg) [nedeltcheva2010]. A link to injuries is not shown in adults [dobrosielski2021], but is in teenagers [gao2019].

**Food.** A session uses part of the muscle's carbohydrate [hamidvand2025]; fast refilling matters only with 8 h or less between sessions [craven2021-glycogen]. Protein drinks limited strength loss in one meta-analysis [pearson2023], but in another, benefits appeared only where calories were not matched [zhao2026]. A deficit costs muscle gain, not strength [murphy2022].

**Recovery aids.** Massage and foam rolling ease soreness a little [dupuy2018, wiewelhove2019]. Stretching does nothing for recovery [afonso2021]. An ice bath does not restore strength [zhu2026], and used after every session it probably costs growth and strength [pinero2024, grgic2023].

**Age, sex, cycle.** Age does not slow recovery on average [fernandes2025]. For sex and cycle phase the studies conflict [davies2018, margoni2025, romeroparra2021, dsouza2026], so there is no default change.

## Proposed model

Inputs per muscle: hard sets (target muscle 1, helper muscle 0.5), RIR, novelty, hours since. Output: a window plus a word (Recovering, Probably ready, Ready).

| Hard sets   | 3+ RIR (easy)                                                              | 1-2 RIR                                    | 0 RIR                                             |
| ----------- | -------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------- |
| up to 3     | 6-24 h, measured at about 4 or more RIR [cornejodaza2024, moranavarro2017] | 24-48 h (partly) [cornejodaza2024]         | 24-48 h [moranavarro2017]                         |
| 3.5-6       | 24-48 h [refalo2023, moranavarro2017]                                      | 24-72 h [refalo2023, davies2018]           | 24-72 h [kotikangas2025, refalo2023, belcher2019] |
| 6.5 or more | 24-48 h (extrapolated)                                                     | 48-72 h (mostly extrapolated) [thomas2018] | 48-96+ h [ferreira2017-bench, soares2015]         |

- **New exercise or muscle** (nothing in 6 months): low end +24 h, high end at least 96 h; second session half of that; then nothing.
- **Hard cardio, legs:** intervals 6-24 h, repeated sprints 24-48 h [petre2024, yang2026; grammenou2024 found lower force still at 24 h].
- **Several sessions:** the window that ends last counts; windows are not added.
- **Learning:** a personal factor per muscle (start 1.0, limits 0.7-1.5). Down 10% or more on the same exercise when trained inside the window, or 5% in two sessions in a row: +0.1. No drop (at most 2%) when trained before it: -0.1. Skipped after a night of 6 h or less. A single 5% drop happens by chance in about 15% of sessions.
- **Soreness** changes only the hint ("start lighter"), never the window.
- **Missing data:** no RIR means the middle column, and the screen says so; no sets means no display.

**Extrapolated:** the half-set for helper muscles, the mapping from bar-speed loss to RIR, two of the nine cells, the size of the novelty and learning steps, and use for muscles that were never tested (calves, shoulders, abs, forearms).

## What popular apps get wrong

- An exact recovery percentage per muscle. No study supports such a number.
- Fixed rest days by muscle size.
- Locking a muscle, or warning in red, until it is "100%".
- Reading soreness, resting heart rate or HRV as readiness to lift.
- "Nervous system fatigue" days after deadlifts: heavy deadlifts were no worse than squats [barnes2019], and fatigue after heavy squats sat mainly in the muscle [thomas2018].
- Acute:chronic workload zones: no proven benefit [impellizzeri2020], null in a trial with 482 players [dalenlorentsen2021]. For runners, a single run more than 10% beyond the longest of the last 30 days did go with more injuries (rate ratio 1.64) [frandsen2025].
- Compulsory deload weeks: a full week off brought nothing and leg strength possibly rose a little less [coleman2024]; lighter weeks cost nothing [pancar2026].
- Cycle-synced plans [dsouza2026].

## Gaps

- Most time-course trials have 10 to 26 young trained men and one or two lifts.
- Hardly anything was measured on calves, shoulders, abs, forearms and glutes.
- No trial tested whether a calorie deficit or low protein lengthens the hours between sessions.
- No trial tested whether a recovery display in an app improves training.
- Months of training on tired muscles, and people over 60 doing hard sets, are barely studied.
- Joints and tendons follow a different clock and are not covered here; see the tendon track.
