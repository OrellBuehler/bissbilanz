# Tendons

> Research notes. Where they propose app behaviour, [README.md](../README.md) and [regulatory.md](../regulatory.md) win.

50 studies, 25 claims in `../data/evidence.json`; exercise doses in `../data/tendon-protocols.json`.

## Short answer

Heavy strength training makes tendons stiffer and slightly thicker [bohm2015, lazarczuk2022]. Ordinary heavy lifts are enough for the Achilles and patellar tendon [jacobs2025]. The app can therefore read tendon loading from logged sets and point out gaps, above all missing loaded calf work. It cannot measure a tendon, and it should not promise fewer injuries.

## What healthy tendons respond to

**Load.** Loads above 70% of maximum raised stiffness clearly (SMD 0.90), lighter loads did not (0.04), but only five light-load groups were pooled [bohm2015]. Newer trials blur the line. In men around 70, 55% and 80% gave the same result at equal work [letocart2024]. Light loads with blood flow restriction matched heavy ones [centner2019-bfr]. In squats, 40-60% of 1RM already reached the presumed strain range on average, yet 7 of 10 people were above or below it [weidlich2023-squat]. Heavy is the best-documented choice, not the only one.

**Tempo.** About 3 s under tension per repetition beat 12 s holds and fast repetitions [bohm2014].

**Amount and frequency.** Between 180 and 300 s per week, on 2.5 to 5 days, made no difference [tsai2024]. Nothing below 180 s was tested, so the lowest useful dose is unknown.

**Time.** Most change came within 8 weeks in one trial [tsai2024] and only at 3 months in a study of nine men, who lost it again after one month off [kubo2012-detraining]. The tendon core is practically not renewed in adults [heinemeier2013].

**Jumps.** Stiffness rises on average [ramirez2022], but in a direct comparison jumps gave only a tendency [bohm2014].

**Other tendons.** Nearly everything above is about two tendons, mostly in men. The one upper-limb trial found a tiny change at the biceps tendon, even after a few 1RM tests alone [hammert2026].

## Counting tendon sets

A set is "heavy for the tendon" at 70% of estimated 1RM or more, or at 12 reps or fewer with at most 3 in reserve. Weekly time is reps x 3 s; eight sets of eight give 192 s. The status is "regular" with heavy sets in three of the last four weeks; one day a week is enough. Days and seconds are shown as plain facts, never as a condition. This conversion is our own, from isometric laboratory protocols to gym sets.

It over-claims in four cases: squats or deadlifts counted for the Achilles, jumps and runs counted as heavy sets, bodyweight moves without a known load, and any status for tendons without studies.

## Recovery

Collagen building in the patellar tendon peaks about 24 h after exercise and is still raised at 72 h [miller2005]. Even so, five sessions a week did as well as two or three [tsai2024], and in patellar tendinopathy one session did as well as three [agergaard2026-terex]. That supports no recovery countdown. "Last loaded on" is enough.

## Food and supplements

- **Collagen:** a meta-analysis found larger tendons but rated the certainty very low [bischof2024]; a 39-man trial found no effect [balshaw2023]. Four newer trials with 11 to 50 people found thicker or stiffer tendons [nulty2025-men, nulty2025-women, lee2025-collagen, miyamoto2025]; three of them come from one laboratory, and none counted injuries. The known gelatin study had eight men and measured a blood marker [shaw2017].
- **Protein:** one small whey trial was positive [farup2014], one controlled feeding trial in older women was not [carroll2024].
- **Diabetes** goes with more tendinopathy (OR 3.67) [ranger2016]. This is an association.

The app measures no tendon outcome, so a food-tendon correlation cannot be computed.

## Prevention

Prevention programmes for patellar tendinopathy show no reliable effect (OR 0.85, 0.67-1.08) [wang2023]. In footballers whose tendons already looked abnormal, preventive training raised injuries [fredberg2008]. Copenhagen adduction did lower groin problems (OR 0.59) [haroy2019]. Shoulder warm-ups in handball worked once [andersson2017] and failed once [achenbach2022]. In runners, a run more than 10% longer than the longest of the last 30 days went with more injuries (HRR 1.64) [frandsen2025].

## Painful tendons (background only, not for the app)

Exercise for three months or longer is first choice, and no add-on is convincingly better [challoumas2023]. Heavy and moderate loads did equally well [agergaard2021], and so did heavy and light shoulder loading [ingwersen2017]. For heel pain, heavy calf raises added nothing to advice and a heel cup [riel2023]. After five years almost a quarter of athletes had not recovered [deng2025], while about 90% of untreated tennis elbows were better after one year [ikonen2022]. Isometric holds as a painkiller were not confirmed [holden2020].

**Warning signs:** suspected rupture (sudden pop, sudden weakness), signs of inflammatory joint disease, new tendon pain after a fluoroquinolone antibiotic [malliaras2025, stephenson2013].

## Where the app would become a medical device

This is a reading of the texts, not legal advice.

- **EU guidance:** MDCG 2019-11 rev. 1 (June 2025) says wellness or fitness apps do not qualify as medical device software. It lists as medical device software a product that uses a patient's data on a specific musculoskeletal condition and recommends personalised rehabilitation exercises to ease the pain. https://health.ec.europa.eu/document/download/b45335c5-1679-4c71-a91c-fc7a4d37f12b_en
- **Rule 11, Annex VIII, Regulation (EU) 2017/745:** software giving information for treatment decisions is class IIa or higher (wording read in the MDCG document). https://eur-lex.europa.eu/eli/reg/2017/745/oj
- **Switzerland:** under Art. 3 of the Medical Devices Ordinance (MepV, SR 812.213), software meant to treat or ease diseases or injuries is a medical device. Read in the version of 1 July 2026. https://www.fedlex.admin.ch/eli/cc/2020/552/de

General conditioning and general information stay on the fitness side. The full review, with a verdict per feature, is in [regulatory.md](../regulatory.md). A programme chosen for "my patellar tendinopathy" very likely does not, whatever a disclaimer says, because the intended purpose decides.

## What popular apps get wrong

These are common claims; we did not test individual apps.

- "Ten minutes, then six hours rest" comes from laboratory-grown ligaments [paxton2012]. The climbing data are from an app, with authors who created the method and the app [gilmore2024].
- "Muscles outgrow tendons": the newest meta-analysis does not support it for adults [pang2026].
- "Injury-proof your tendons" has no general proof [wang2023].
- Recovery percentages for tendons have no measured basis.

## Gaps

- No adaptation studies found for hamstring, gluteal, adductor, triceps, elbow, finger or foot tendons in healthy people.
- Nothing usable found on conditioning of the wrist or the long head of the biceps, nor tendon data for kitesurfing.
- No tested limit for jump contacts, and no test of the pain cut-off of 5 out of 10.
- Women are under-represented; many trials here enrolled men only.
- Copper and leucine alone: not searched in depth.
