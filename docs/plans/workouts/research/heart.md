# Heart rate in strength training: what it can and cannot tell

> Research notes. Where they propose app behaviour, [README.md](../README.md) and [regulatory.md](../regulatory.md) win.

Twenty-five studies, all read at least as abstracts, six of them also in parts of the full text; citations and quotes checked against Europe PMC. Most are small trials with young men. Limits marked "our choice" are product decisions, not findings.

## Short answer

Yes, the app can show which heart rate goes with which exercise. It should say "goes with", not "causes": repetitions, rest, body position and order count as much as the exercise. It should show a typical value from many sets, not single readings. And it should not treat a high value as good.

## How exact is the wrist?

Over a whole lifting session a recent Apple Watch was 0.4 beats low on average, with a typical error of 1.8 [yun2026]. Right after the set the picture changes. Five seconds after the last repetition the typical error was 9 beats for Apple, 16 for Garmin, 22 for Fitbit and 25 for Samsung, on average too low. One minute later all four were within about 2 beats [lee2026-postset]. An older meta-analysis fits: wrist sensors read 7 beats low in lifting, and the error grows with heart rate [zhang2020-ppg]. Across all activities the Apple Watch has almost no average error [lambe2026].

The exercise matters. Squats gave Apple the largest error, squats and deadlifts the others [lee2026-postset]. In another study the Apple Watch followed squats, deadlifts and rows well, but not curl to overhead press or burpees [stove2022]. A Garmin failed in hard deadlift sets, and always on the inner side of the wrist [bovell2026].

A chest strap is better but not perfect: about 6% error in lifting [boudreaux2018] and one to three seconds of delay, with flattened peaks [sabioni2025].

## When is the peak?

Measured by ECG, heart rate went from 108 before the set to 144 five seconds after it, 133 after 30 seconds and 122 after a minute [lee2026-postset]. So the peak lies at the end of the set or just after. No study we found shows the exact second. The app should look for the highest smoothed value up to 30 seconds after the set, not read the value when "done" is tapped (our choice).

## What pushes it up?

- **Repetitions.** Thirty squats with a light weight reached 153, ten reached 121 [lassing2025-reps].
- **Rest.** Same sets, 60 instead of 180 seconds: 140 against 119 on average in squats [scott2023].
- **Weight.** At ten repetitions, 143 with the heaviest and 129 with the lightest load [lassing2023-load].
- **Position.** Standing squats 123, seated leg press 97. About 15 of those beats were there before the set [lassing2025-position].
- **Breath holding.** Only 2 to 5% [hummelmann2026].

Does more muscle mean a higher heart rate? Often. Squats stood above bench press in every protocol [scott2023]. But biceps curls beat leg extensions and rows in one trial [moreira2017]. A fixed table of exercises would therefore be wrong. The app should use the user's own sets, at least 8 from at least 3 sessions (our choice).

## What does it mean?

**Not calories.** In lifting, 63 to 82% of maximum heart rate went with only 33 to 47% of maximum oxygen use [collins1991]. At the same heart rate, 20 minutes of circuits burned 168 kcal and running 244 [brewer2021].

**Not a better set.** We found no study that links heart rate in sets with growth or strength. Indirect evidence speaks against it: short rest raises heart rate, but short rest does not build more muscle [singer2024] or strength [alcaraz2011].

**Perhaps getting stronger.** After 12 weeks the same weight caused 94 instead of 108 beats in older men, while the same relative effort caused the same heart rate as before [mccartney1993]. This is the most useful trend, though it rests on one old study.

## Resting by heart rate

One seven-week trial with 21 finishers found larger 10RM gains with rest guided by a heart rate monitor than with two fixed minutes [piirainen2011]. Nobody has repeated it. The drop in heart rate after a run varies by 13% from day to day, against 3% for heart rate during the run [buchheit2010]. Timed rest stays the default.

## Zones and cardio minutes

Weight circuits raise maximum oxygen uptake compared with no training [munozmartinez2017]. Against ordinary lifting, trained men gained the same in a shuttle run [alcaraz2011]. Normal sets for seven weeks did not change oxygen uptake [piirainen2011]. Lifting minutes should not be sold as cardio minutes.

## Comparing over time

The same session repeated three times gave similar heart rates on ECG [lee2026-postset]. From the published spread we calculate that one session must differ by about 14 beats, and the mean of three by about 8, before it is more than noise. That is our arithmetic, without the watch error. The app uses 15 and 10 (our choice).

Losing 3% of body weight as water added 6 to 13 beats before sets [kraft2010]. A room at 30 degrees [casadio2017] and 200 mg of caffeine [martosarregui2025] changed little. The app should therefore not blame coffee or heat.

## Staying a fitness app

No alarms, no red values, no "too high", no heart health conclusions, no maximum heart rate from lifting, no advice for heart conditions or medication except "please ask your doctor".

## What popular apps get wrong

- They print the peak of a single set to the beat.
- They read the wrist at the moment the set ends, when it is worst.
- They turn lifting heart rate into calories, zones and cardio load.
- They reward a high heart rate as effort.
- They signal "recovered" from the drop between sets.
- They mix watch and chest strap in one trend.

## Gaps

- We found no second-by-second heart rate of real sets, and no wrist test over many gym exercises.
- The watch data by second after a set come from one lab with young men. We did not look into skin tone or tattoos.
- We found no trial on heart rate during sets and muscle growth.
- Only one trial on rest guided by heart rate.
- We found no usable study on sleep loss and heart rate in lifting.
