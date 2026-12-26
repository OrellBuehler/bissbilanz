# Stretching and mobility

> Research notes. Where they propose app behaviour, [README.md](../README.md) and [regulatory.md](../regulatory.md) win.

55 studies, 24 claims (`../data/evidence.json`), 39 drills (`../data/stretches.json`).

## In short

Stretching does one thing well: it lets a joint move further. It does not prevent injuries overall, speed up recovery or fix posture, and it hardly builds muscle. Lifting with weights gives about the same range on average. So stretching belongs in the app as an opt-in goal for the few muscles where someone needs more range, not as a full-body quota.

## How much helps

- Weeks of stretching have a large effect on range [ingram2025-dose, konrad2024-chronic, arntz2023]. In degrees: about 8-12 at stiff hamstrings [mendezrebolledo2026], about 5 at the ankle [medeiros2018-ankle]. Stiff people gain more.
- Dose is disputed. The newest dose study sees gains level off at 4 min per muscle in a session and 10 min per week [ingram2025-dose]. Its authors add that this may only reflect that few trials used more. An older review suggests 5 min a week on 5 days [thomas2018-b], another finds more is better [arntz2023], and one finds no dose effect at all [konrad2024-chronic]. The 2025 expert panel recommends 2-3 sets of 30-120 s daily [warneke2025-delphi].
- Spread it out: 3 x 2 min worked, 1 x 6 min did not [nakamura2020-frequency]. This is one trial with 24 men; the meta-regressions find no effect of frequency.
- Static and contract-relax stretching beat dynamic stretching for lasting range. Going into pain is not needed.
- One short session does not beat measurement error; around 70 min in total does [mendezrebolledo2026]. At 10 min a week that is about 7 weeks.
- After stopping, part of the gain is lost within 2-6 weeks [konrad2025-detraining]. Two to three days a week keep it [rancour2009].

## Around training

- Static holds of 60 s or more per muscle right before a maximal strength effort can cost strength (ES -0.84); for jumps and sprints the studies disagree. Below 60 s the loss is not significant (-0.13) [warneke2024-forcedeficit]. Inside a full warm-up, short stretches changed nothing [blazevich2018].
- A warm-up works by heat [wilson2025-warmup]. Light cycling raises short-term range as much as stretching or rolling [warneke2024-warmuprom]. Dynamic drills help jumps and sprints a little [li2023-warmup].
- Lifting with external load improves range about as much as stretching; adding stretching to lifting added nothing [alizadeh2023, afonso2021-strength, favro2025]. Body-weight work alone showed no effect, in four comparisons only.

## Where it does not work

| Hope             | Evidence                                                                                                                                                              |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fewer injuries   | OR 0.95, not significant [afonso2026-injury]; strength training RR 0.32 [lauersen2014]. One large unblinded trial saw fewer muscle and tendon injuries [jamtvedt2010] |
| Less soreness    | 1-4 points out of 100 [herbert2011]                                                                                                                                   |
| Faster recovery  | No better than rest [afonso2021-recovery]                                                                                                                             |
| Better posture   | No effect; strengthening helps the upper back and neck [warneke2024-posture]                                                                                          |
| Muscle growth    | d 0.13 (not significant) below 15 min per session, 0.28 above [warneke2024-hypertrophy]; one hour a day matched three short calf sessions a week [warneke2023-calf]   |
| Stronger tendons | Tendon stiffness does not change [warneke2024-passive]                                                                                                                |

Possible benefits with thin evidence: lower arterial stiffness after 4-12 weeks [logan2026-arterial] and a little less neck-related disability, about the same as with strength training [guo2026-neck].

## Caution (background only, the app asks for no complaints)

- Pain at the heel bone (insertional Achilles): a programme without calf stretching and deep ankle bending did better in one trial of 42 people [pringels2025-IAT].
- Pain at the sit bone: experts limit deep hip bending at first [nasser2021-PHT].
- Very flexible joints: more knee injuries in contact sports [pacey2010-hypermobility]. No trial tested whether stretching harms them; advising strength instead is caution, not evidence.

## How the app counts

1. **Minutes per muscle and side** = hold time x sets / 60, for static and contract-relax stretches. Main target 1.0, helper 0.5 (the same convention as for sets). Never add left and right together; show the lower side.
2. **Bands per week:** under 5 min "below the usual study dose", 5-9 "works", 10 or more "full dose, more adds little range". Only for muscles the user picked as a mobility goal.
3. **Spread:** default 3 days a week with 2 x 60 s; 2 days to maintain. All minutes on one day: hint to split.
4. **Lifting** appears beside it as "N full-range sets". No conversion into minutes, because no study gives a rate.
5. **Dynamic drills** count as warm-up, **foam rolling** as its own minutes, **loaded stretches** as sets of the exercise. Yoga and Pilates are sessions without muscle credit.
6. Stretch minutes never fill a set-volume band, never count as tendon work, never shorten a recovery window and never make a muscle "neglected".

**Targets it may show:** minutes and days per chosen muscle; for hamstrings and calves also the expected gain in degrees. **Not:** injury risk, posture, recovery, growth, "flexibility age", norms or left-right verdicts.

At 10 min per muscle and side, both hamstrings and both calves already take 40 min a week if stretched one side at a time. That is why a full-body target makes little sense.

## Home tests

| Test                              | Change that counts as real                                                        |
| --------------------------------- | --------------------------------------------------------------------------------- |
| Knee to wall                      | 2 cm [powden2015-WBLT]                                                            |
| Straight leg raise                | 7 degrees [neto2015-AKE-SLR]                                                      |
| Knee extension, hip at 90 degrees | 8-12 degrees [neto2015-AKE-SLR, mendezrebolledo2026]                              |
| Sit-and-reach                     | varies about 9% between tests; reflects hamstrings only moderately [ayala2012-SR] |

Trained testers produced these values; at home the error is probably larger. Movement-screen scores are not good enough to predict injury [moran2017-FMS], although an earlier review found a link [bonazza2017-FMS].

## Drill library

`basis: study` (6 of 39) means the position itself was tested: three by how taut the muscle gets in 14-21 men, three by gained range. For 14 more, only the muscle or method was studied; for 19 nothing direct was found. Doses are rounded from the rules above; foam rolling uses a published suggestion [behm2020-FRdose]. Some drills carry a fixed line such as "Skip this if your heel hurts", the same for everyone. Only the lines for heel and sit bone rest on cited sources; the others are common caution.

## What popular apps get wrong

- They sell stretching as injury prevention, recovery or posture correction.
- They set a full-body stretch routine for everyone, whether range is missing or not.
- They warn against all static stretching before training, although only long holds matter.
- They present foam rolling as releasing fascia. It is a short-lived gain in range, like any warm-up, and not a lasting one at the ankle.
- They count stretching as recovery or activity minutes that improve a score.
- They show small changes in a flexibility test as progress.

## Gaps

- 80% of dose trials are on hamstrings and calves. Hip flexors, quads, shoulder and spine are thinly covered.
- No study found that converts lifting sets into stretch minutes.
- Nothing on stopping for longer than 6 weeks, and few data on people over 65.
- No test of the best warm-up for ordinary strength training was found.
- No trial on stretching in hypermobile people was found.
- No error data for users measuring themselves at home with a phone.
