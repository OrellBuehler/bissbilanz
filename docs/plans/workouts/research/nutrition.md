# Nutrition and training: what the evidence supports

> Research notes. Where they propose app behaviour, [README.md](../README.md) and [regulatory.md](../regulatory.md) win.

56 studies, 24 claims. Study ids in brackets refer to `../data/evidence.json`. Our own choices and calculations are marked.

## Protein

For people who lift, daily protein has good evidence and a small benefit: about 2.5 kg on a one-rep maximum and 0.3 kg of fat-free mass on top of what training does [morton2018]. It levels off near 1.6 g per kg of body weight per day. Strength levels off at 1.5 [tagawa2022], and in people aged 65 or more 1.2 to 1.59 already helps [nunes2022]. The plateau is not sharp. Its 95% interval runs from 1.03 to 2.20 [morton2018], and another analysis finds slow gains above 1.3 without a cap [tagawa2020]. The app should show a band, not a pass mark.

In an energy deficit, more protein makes sense. In young men who dieted hard for four weeks, 2.4 g/kg gained 1.2 kg of lean mass and 1.2 g/kg gained 0.1 kg, with equal strength [longland2016]. Lean lifters may need 2.3 to 3.1 g per kg of fat-free mass [helms2014]. For heavier adults who lose weight, more than 1.3 g/kg is a useful floor [kokura2024].

Plant protein gives the same strength. Muscle gain is slightly lower, except with soy [reidmccann2025].

## Does the Protein Distribution card hold up?

Only weakly. Its score is based on a study of eight people who did not train, in which an even split raised muscle protein synthesis by 25% [mamerow2014]. Trials that measured the body mostly do not confirm a benefit. In 41 dieting adults who lifted for 16 weeks, 10/20/60 g and 30/30/30 g gave the same result [hudson2017], and so did an even split in 43 dieting women [deleon2024]. In 26 young men who wanted to gain muscle, more protein at breakfast tended to help, P=0.06 [yasuda2020], so the split may matter a little.

The per-meal cap is also in doubt. After training, 100 g of protein was used for more than 12 hours, with little extra burned [trommelen2023]. It measured one session and no muscle growth, so it does not prove one big meal is best. The older dose of 0.4 g/kg per meal [moore2015] is a fair hint for older adults.

The recommendation is to replace the score with "Protein for training" in g/kg per day and to show the split as a detail without a verdict. Timing around the workout makes no important difference [casuso2025]. The bedtime protein trial did not match total protein [snijders2015].

## Energy

A deficit blocks muscle gain; strength can still rise. Around 500 kcal a day, lean-mass gain disappears [murphy2022]. In athletes, losing 0.7% of body weight a week was better than a faster plan [garthe2011]. In overweight adults the speed made no difference to fat-free mass [ashtarylarky2020], so a speed warning should depend on how lean the user is. When gaining, a faster gain mostly adds fat [helms2023], and an extra 485 kcal a day added no muscle in trained men [henselmans2026].

Eating far too little for the training load can harm hormones and bones in both sexes [mountjoy2023].

## Carbohydrates, fasting and keto

Carbs before lifting add volume mainly in sessions over 45 minutes or after 8 hours without food [king2022]. Over weeks, 15 of 17 studies found no effect on performance [henselmans2022]. A calorie-free thick breakfast worked as well as a real one [naharudin2020]. Lifting fasted or fed gave equal gains after 12 weeks [vieira2025]. Keto and eating windows show no clear harm to muscle, with wide uncertainty [wang2025-keto, verdi2026].

Endurance is different. Carbs during long sessions help [ramoscampo2024]. The usual advice is 30 to 60 g per hour, and up to 90 g beyond 2.5 hours [burke2011-carbs], although the meta-analysis found no effect of dose.

## Supplements

Creatine adds strength [wang2024-creatine]. Body weight rises by about 0.9 kg [pashayee2024]. The rise in lean mass comes in the first week, before any training [desai2025], and directly measured growth is tiny [burke2023-creatine]. The rise is probably mostly water [brooks2023]. Without loading, muscles fill up over about 28 days [hultman1996], so those days stay out of the maintenance estimate. Ignored, this jump shifts a 28-day maintenance estimate by about 240 kcal a day (our calculation).

Caffeine helps from about 1 to 2 mg/kg [grgic2022]. The sleep cost depends on the dose: 400 mg disturbs sleep even 12 hours before bed [gardiner2025], while a regression over older trials asks for about 13 hours after 217 mg [gardiner2023]. For one coffee the two sources disagree, 4 hours against 8.8, and a newer meta-analysis found no straight line between dose and harm [chang2025]. The app therefore uses steps: up to 100 mg 4 hours, up to 200 mg 9 hours (estimate), above that 12 hours. The fixed 14:00 default in the app is too strict for one small coffee and too lax for a pre-workout drink.

Nitrate and beta-alanine help narrow tasks [poon2025, maughan2018]. Vitamin D [bislev2021], magnesium [wang2017-magnesium] and iron [smid2024] help only when something is missing. Omega-3 is unclear [uchida2024]. Daily high-dose vitamins C and E cut lean-mass gain in older men [bjornsen2016] but not in younger adults [paulsen2014].

While dieting, more sets did not protect more muscle: 5 sets per exercise were no better than 3 [roth2023], and 30 weekly sets no better than 12 [naityahia2026].

## Water, alcohol and sleep

Losing about 3% of body weight as water costs strength and repetitions [savoie2015]. After training, 0.5 g/kg of alcohol did no harm [barnes2011-alcohol], 1 g/kg slowed recovery after extreme exercise [barnes2010-alcohol], and 1.5 g/kg cut muscle protein synthesis [parr2014]. (8 to 11 men per trial.) After a short night maximal strength changes by about 3%, which is not certain, and repetitions may drop more [craven2022].

## Can the app link one person's food and training?

Only in a few cases. A one-rep maximum varies by about 4% from test to test without any real change [grgic2020]. By our calculation, one session must differ from another by about 12% before it means something, and the mean of three sessions by about 7%. Slow trends make chance links look real [afyouni2019]. In our simulation, two unrelated rising series looked "significant" in 40 to 86% of cases. In 43 athletes with 12 weeks of full logs, food and sleep data improved the prediction of recovery only modestly [rothschild2024].

Three comparisons are defensible: short against normal sleep, fasted against fed for long sessions, and caffeine against none. Each needs about 15 sessions per side to find a 5% effect. The app's present confidence levels (14 days "medium", 30 days "high") are too generous for training data. With 14 points, a correlation of 0.5 has an interval from -0.04 to 0.81.

Food logs also under-report energy by about 315 to 820 kcal a day [mckenzie2021]. Energy balance should come from the weight trend. Four logged days including a weekend day are enough for usual protein intake [singh2025].

## What popular apps get wrong

Our reading, not a survey.

- Countdown for a protein window after training: not supported [casuso2025].
- "Your body can only use 30 g per meal": contradicted by the longest tracer study here [trommelen2023].
- Explaining one bad workout by yesterday's food [grgic2020].
- Counting the creatine jump as muscle, or as fat [desai2025].
- One caffeine cut-off for every dose [gardiner2025].
- Carb targets for lifters copied from endurance sport [henselmans2022].
- A deficit computed from logged calories as if it were exact [mckenzie2021].

## Gaps

- Women are under-represented, above all for creatine, alcohol and caffeine timing.
- No long training trial compares very large single protein doses with an even split at 1.6 g/kg.
- Pre-workout fibre advice rests on field reports [costa2025], and we found no good meta-analysis for sodium and lifting.
- We found no strong figure for the day-to-day variation of repetitions or of a one-rep maximum estimated from logged sets. The limits above use lab tests and are probably too optimistic.
