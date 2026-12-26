# Muscles: what an exercise trains, and what "neglected" can mean

> Research notes. Where they propose app behaviour, [README.md](../README.md) and [regulatory.md](../regulatory.md) win.

49 studies, all confirmed in Europe PMC. Certainty is given in brackets. Study ids refer to `../data/evidence.json`; the exercise table is `../data/muscles-map.json`.

## 1. Counting sets

Count a hard set as 1 for the target muscle and 0.5 for a helper [moderate]. In 67 studies with 2058 people this method described muscle growth better than counting helpers fully or not at all [pelland2026]. The older expert advice was to count one to one, because data were missing [schoenfeld2019-setvolume]. Three limits matter:

- The 0.5 was chosen, not measured. It rests on quads, arms and chest. For back, glutes, calves and shoulders it is an extrapolation.
- In arms it holds roughly: a row gave 47% of the biceps growth of a curl [mannarino2021]. In beginners, compounds alone still grew the arms as much as compounds plus curls over 10 weeks [gentil2013].
- For some muscles it is wrong (see below), so the map uses overrides.

Useful numbers: growth becomes measurable at about 4 fractional sets a week and is most efficient at 5 to 10 (preprint text of pelland2026; the published text is not open). More than about 11 fractional sets for one muscle in one workout shows no detectable extra benefit [remmert2026].

## 2. What the big lifts really grow

| Exercise             | Grows                                                                                  | Hardly grows                               |
| -------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------ |
| Squat                | quads, glutes (+6.7% when deep, +2.2% when half), adductors (+6.2 vs +2.7%) [kubo2019] | hamstrings, gluteus medius [plotkin2023]   |
| Leg press            | gluteus maximus +15.4%, adductor magnus +6.2%, vasti [kinoshita2026]                   | rectus femoris +1.1%, hamstrings           |
| Hip thrust           | gluteus maximus, about the same as squats [plotkin2023]                                | hamstrings, gluteus medius                 |
| Leg extension        | all quads, rectus femoris +13.2% [kinoshita2026]                                       |                                            |
| Bench press          | chest, front delt, triceps [lanza2024]                                                 | side delt; long triceps head [brandao2020] |
| Standing calf raise  | gastrocnemius +9 to +12% [kinoshita2023]                                               |                                            |
| Seated calf raise    | soleus +2.9% [kinoshita2023]                                                           | gastrocnemius +0.6 to +1.7%                |
| Squat, deadlift, row |                                                                                        | neck, no change [conley1997]               |

Contradictions: one small trial found equal rectus femoris growth from squats [kojic2022], and in a larger one squats grew it by 2 to 8%, against 11 to 18% with leg extensions [kassiano2026]. The map therefore lists the rectus femoris as "also involved" for squats and gives the leg press 0.

Hamstrings need a hinge or a curl. Nordics grew mainly the semitendinosus, stiff-leg deadlifts the semimembranosus [morin2025]; long-length eccentric curls grew the biceps femoris long head [maeo2024]; seated curls beat lying curls [maeo2021].

## 3. Activation (EMG)

EMG amplitude is not a validated predictor of growth [vigotsky2022]. Hip thrusts showed higher glute EMG than squats, and growth was the same [plotkin2023]. It is not worthless: in one trial EMG broadly matched growth [kinoshita2026], and activation maps matched where inside a muscle growth occurred, but not which muscle grew most [wakahara2017]. For the app: three levels (target counts 1, helper counts 0.5, also involved counts 0) and an evidence tag, never "% activation" [moderate].

## 4. Which muscle groups

The map has 24 groups (18 tracked by default, 6 opt-in) and 5 sub-regions.

- Backed by growth trials: gastrocnemius vs soleus, gluteus maximus vs medius [attarieh2026], rectus femoris vs vasti, long triceps head [maeo2023], side delt [larsen2025].
- Thin: upper chest, one of three sites in one trial [chaves2020].
- Convention: lats vs upper back vs traps, rear delt, cuff, abs vs obliques, forearms, shins, hip flexors. They are useful for logging, but growth data are missing.

Of 249 exercise-to-muscle links in the map, 41 come from measured growth. The other 208 are anatomical reasoning and are marked as such.

## 5. Neglect and balance

Honest definition: a muscle is neglected when it gets fewer than about 4 fractional sets a week over the last 4 weeks [low]. The threshold has a source, the window is a design choice. Young adults kept muscle on one ninth to one third of their training, older adults did not [bickel2011], so a planned low phase should read "maintaining", not "neglected".

Imbalance is a different claim and mostly unproven [moderate]:

- The hamstring-to-quad ratio has limited value for predicting injury [kellis2023]. Against that, one cohort found 4.7 times the risk with untreated imbalances [croisier2008].
- The 10 to 15% left-right limit has no solid origin [parkinson2021]; injury studies are split 8 no, 10 partly, 10 yes [helme2021].
- Healthy adults push 1.6 to 2.7 times what they pull [negrete2013].
- 41 reviews show no agreement that posture causes back pain [swain2020].

What people skip: regular male trainers skip hips (27% train them), women chest (37.5%) [loustalot2013]; competitive bodybuilders do fewest direct sets for hamstrings [bazvalle2026]; lifters have relatively weak external rotators [kolber2009] [low].

## 6. Prevention and health

- Hamstring programmes in football: risk ratio 0.51, but the prediction interval is 0.18 to 1.40 and there is no clear effect below 75% adherence [gu2026]. A stricter Nordic-only analysis is inconclusive [impellizzeri2021]. Dose: 48 repetitions a week for 2 weeks, then 4 to 8 keep the adaptation [miura2025] [contested].
- Copenhagen adduction: odds ratio 0.59 in football [haroy2019], no effect in rink hockey [quintana2026] [contested].
- Balance work lowers ankle injuries by 42% in football [alattar2022-ankle]; a shoulder warm-up lowers shoulder problems in handball [andersson2017].
- **Adults who train for fun: no proven effect**, risk ratio 0.94 (0.80 to 1.09) [liddle2024].
- Older people: balance and functional exercise lowers falls by 24% [sherrington2019] [high].
- Back pain: exercise lowers risk by 33% [shiri2018]. Pelvic floor training treats leakage in women [dumoulin2018]. Grip is a marker, not a proven lever [wu2017].

## 7. Different targets per muscle?

No good evidence [moderate]. The ACSM review states that its evidence did not compare muscle groups [currier2026]. One meta-analysis found that only triceps gained from more than 20 sets, but it counted presses fully [bazvalle2022]. One default range for all muscles, adjustable by the user.

## What popular apps get wrong

1. Credit hamstrings for squats and leg presses.
2. Show "% activation" as if it were growth.
3. Count every set fully for every muscle, or ignore helpers.
4. Print minimum and maximum set tables per muscle as science.
5. Turn asymmetry or push-pull ratios into injury warnings.
6. Rate a muscle as neglected from a few days of logs.

These are common patterns; no survey of apps was done in this track.

## Gaps

- No trial found that measured lat, upper back, trap, rear delt, forearm, shin or hip flexor growth from common exercises.
- Nearly all trials: 7 to 12 weeks, 10 to 60 young, mostly untrained people.
- No peer-reviewed survey on neglected calves, neck or forearms.
- No study tests whether a "neglected muscle" alert helps anyone.
- Not used because retracted: a 2025 Copenhagen meta-analysis (PMID 40827942) and four training papers by Barbalho and colleagues on isolation exercises and set volume (PMIDs 29781936, 31072272, 31188644, 30779716). A squat vs hip thrust trial by the same first author (PMID 31975359) is not retracted but was left out as a precaution.
