# Workout module: decisions

Answers from 2026-12-23. Study ids refer to `data/evidence.json`.

## Last questions

### Where should building start?

**Open.** The repairs to today's app do not depend on training. Logging is the first training phase, because every overview needs your logs first.

- **Repairs first, then logging** (recommended): A handful of small pull requests. You get correct calories early, and the training data can be prepared meanwhile.
- **Logging first**: You can log workouts sooner. The repairs follow later.
- **Only the repairs for now**: Training waits until you say so.

### Who should record your strength workouts on the watch?

**Open.** Apple Watch runs only one recorded workout at a time. If a second app starts one, the first one ends. So either our watch app records, or Apple's Workout app does. Both fill your rings and Fitness, and both give you heart rate per exercise.

- **Our watch app** (recommended): Start on the iPhone and the watch starts too. Sets, weights and live heart rate on your wrist, and a tap when the rest ends. Until it is ready, you use Apple's app as below.
- **Apple's Workout app, as today**: You log sets on the iPhone. Heart rate is matched by time some minutes after the workout. No sets on the wrist. Saves four pull requests.

### What do you want to see about heart rate?

**Open.** The app can show which heart rate goes with which exercise, but not that the exercise alone causes it. Ten more repetitions or a shorter rest change it as much. Right after a set a watch is also about 10 beats off, so we show usual values from several sets.

- **The curve of one workout with your sets** (recommended): Shows at a glance where it went up.
- **Exercises side by side** (recommended): Your usual peak per exercise, once there are 8 sets from 3 workouts. Shows repetitions and rest beside it, because they matter just as much.
- **The same sets over the months** (recommended): In an older study the same weight caused 94 instead of 108 beats after 12 weeks. The most useful trend, but rests on little evidence.

Studies: lee2026-postset, scott2023, moreira2017, mccartney1993

### Where may your heart rate from workouts be kept?

**Open.** The website and the assistant only see what is on the server. The exact beats always stay in Apple Health. Heart rate is off until you switch it on.

- **Figures per set and a thin curve** (recommended): Four values a minute, about 1 KB per workout. The curve then works on the web too.
- **Only figures per set**: Peak per set and the average of the workout. The curve shows on the iPhone only.
- **Everything stays on the iPhone**: The most private. Nothing about heart rate on the web or in the assistant.

### How much cardio should the goal "Build muscle" suggest?

**Open.** The guideline is 150 minutes a week for everyone, and hard minutes count double. About half of it already goes with most of the difference in health studies. No study shows the best amount beside a muscle plan. Whole muscles grow the same with cardio, and you can change the number for every goal.

- **90 minutes** (recommended): Our own choice. Leaves room for leg training next to three or four strength days.
- **150 minutes, like every other goal**: The official number. Many lifters will miss it most weeks.
- **No target, only the minutes**: The quietest. Cardio is then easy to forget.

Studies: who2020, garcia2023, monserda2023

### What do you want to see about your cardio?

**Open.** The weekly minutes are always shown. These come on top. The best sign of progress is a lower heart rate at the same pace. The fitness value of the watch is popular, but was about 6 points too low on average.

- **Heart rate at your usual pace** (recommended): Compares your last 4 steady runs or rides with 4 older ones.
- **Easy, moderate and hard minutes** (recommended): One bar for the last four weeks.
- **The VO2max of the watch, with its error**: One line in the details, without a grade or fitness age.

Studies: shushan2023, vesterinen2014, rosenblat2025, lambe2026-vo2max

### Should workout calories also raise your protein and fibre goals?

**Open.** Today every goal grows with the workout. No study supports more protein or fibre because of one session. Sessions burn mostly carbs and fat.

- **No, only calories, carbs and fat** (recommended): Changes today's behaviour on all platforms, in one small step.
- **Yes, as today**: All goals grow by the same share.

Studies: melanson2005, henselmans2022

### May Android ask for exact alarms at your first rest?

**Open.** A phone lying still falls asleep within minutes, on Android 16 after about one. Without this permission the sound can come well after the rest has ended. The countdown on screen is right either way.

- **Yes, ask once** (recommended): The system page "Alarms & reminders" opens. No service runs in the background.
- **No, a late sound is fine**: Nothing to allow. You look at the screen instead.
- **Keep the app running instead**: A visible background service. Needs a review by Google, uses more battery, and is not certain to be on time either.

### May the rest sound break through Focus on the iPhone?

**Open.** Without it, a rest that ends during Do Not Disturb stays silent. It probably needs a new entitlement and new signing profiles from you.

- **Yes, as a later step** (recommended): The first version respects Focus. You set up the profiles when it suits you.
- **Yes, from the first version**: You create the profiles before the lock screen phase.
- **No**: Focus always wins.

### Which drawings should the first version use?

**Open.** The open drawings are free to use with a credit, but their share-alike licence forbids technical locks. Whether app store copy protection counts as one is not settled.

- **The open drawings** (recommended): They cover most of the 200 exercises. About 20 show only the body map at first. They sit in their own folder, so they can be swapped at any time.
- **Open ones on the web, body map only in the apps**: Avoids the store question. The apps look barer at first.
- **Wait for our own**: Clear rights, and a lot of drawing before anything ships.

### Who checks the medical side before tendons and the pain note ship?

**Open.** Our review is careful reading, not legal advice. No official text judges a training app with a pain note. This matters only for phase 7.

- **You ask Swissmedic by mail** (recommended): We prepare the feature table and the wording. You send it.
- **A lawyer**: More certain, and costs money.
- **Leave the pain note out**: Only tendon training and the general help page ship. The lowest risk.

### Which activities do you do besides lifting?

**Open.** Every activity can be logged or imported. Your answer decides which ones stand first in the list and which extra blocks come first. Name your sports in the note.

- **Running or hiking**: Distance, pace and heart rate. Loads calves and Achilles tendons.
- **Cycling, indoor bike or rowing**: Endurance that is easy to combine with leg days.
- **Swimming**: Time and distance. Loads shoulders.
- **Climbing or bouldering**: Finger flexors and elbows.
- **Kitesurfing or other board sports**: Grip, elbows, trunk, knees and ankles.
- **Team or racket sports**: Sprints and turns: hamstrings, groin, elbow.
- **None right now**: Cardio stays available, with walking and running first.

## What it is for

### What should training in the app help with first?

- **Build muscle:** About 10 to 20 weekly sets per muscle, 5 to 30 reps, close to failure.
- **Get stronger:** 2 to 3 heavy sets per main lift, two or three times a week, at 80% of your maximum or more.
- **Stay healthy with little time:** Two days a week for all major muscles. This is the guideline minimum.
- **Keep muscle while losing fat:** Links most directly to your food log: protein, size of the deficit, strength trend.
- **Robust tendons and joints:** Heavy, slow loading for chosen tendons, over months.
- **Move better:** Range of motion as a goal of its own, with stretching time per muscle.

Note: The user picks the goal and can change it over time, for example six months of strength, then size or range. See goals.md.

Not chosen: none.

Studies: currier2026-acsm, pelland2026

### Where should training live?

- **A Training tab you can switch on:** Whoever trains swaps it in for Foods or Insights. Whoever does not never sees it.

Not chosen: Inside More, plus a row on Today; Through the round plus button.

### In which order should it reach your devices?

- **All three with every phase:** Same features everywhere from day one. Each phase takes roughly three times the work before you can use it.

Not chosen: Web first, then both apps; One phone app first.

## Exercises and muscles

### How should targeted muscles look?

- **Map on top, bars below:** The map shows where, the bars show how much. Exercise and plan pages use a small map only.

Not chosen: Body map; Ledger bars.

### Which body map should we draw?

- **Redraw our own:** Start from the better-looking figure and split shoulders, lats and side hip ourselves. Costs design time once, then fits the list and the app's style.

Not chosen: 17 muscles, male and female figure; 28 muscles, one neutral figure.

### How finely should muscles be split?

- **24 groups, 18 switched on:** Neck, forearms, shins, rotator cuff, hip flexors and pelvic floor are there if you want them. Sub-regions open on tap.

Not chosen: 12 simple groups; Every head.

Studies: kinoshita2023, attarieh2026, kinoshita2026

### How should indirect work count?

- **Half a set:** The app shows the split, so you can always see why.

Not chosen: Only direct sets; Every set counts fully.

Studies: pelland2026, remmert2026

### When is a muscle neglected?

- **Below your own target:** You set a target per muscle. More work to set up, and it catches smaller gaps.

Not chosen: Fewer than 4 sets a week; Out of balance with its counterpart.

Studies: pelland2026, kellis2023, parkinson2021

### Where should the exercises come from?

- **Our own list of about 200, from public-domain text:** Starts from free-exercise-db (897 exercises, English, public domain). We write the German and our own muscle links, each marked as measured or anatomical. You can always add your own.

Not chosen: Import wger; The biggest list we can get; Only exercises I add myself.

### How should an exercise be shown?

- **Open line drawings:** 562 drawings that take the app's ink colour. CC BY-SA, so they need a credit page. They are AI-generated and human-reviewed. How that licence fits app stores is not fully settled.

Not chosen: Body map and text only; Our own drawings.

## Building and following a plan

### How should a plan repeat?

- **You choose per plan:** Weekdays or rotation. A bit more to build, and the reminder rule exists already for the weekday kind.

Not chosen: Fixed weekdays; Next one up.

Studies: ramoscampo2024-b, pelland2026

### How do you want to build a plan?

- **Empty editor with live checks:** Add exercises and watch the weekly sets per muscle change as you go.
- **Start from a template:** Full body, upper / lower, push / pull / legs, two-day minimum. Then change anything.

Not chosen: Answer a few questions; Ask the assistant.

### How should the app judge a plan?

- **Named checks:** Each says what it looked at and links its studies. Hints, never blocks.

Not chosen: Checks with a summary; A score from 0 to 100.

Studies: kellis2023, remmert2026, currier2026-acsm

### How do you log sets in the gym?

- **One set at a time:** Big numbers and one button. Best with sweaty hands and on the watch, slower to look back.

Note: Also as a Live Activity on iOS. See logging.md.

Not chosen: Table; Table, with a focus view.

### Should you log how hard a set was?

- **One tap after the last set:** 0, 1–2 or 3+ reps left. Enough for weight suggestions and the recovery window. Skipping it is fine.

Not chosen: Reps left for every set; One question per exercise; Not at all.

Studies: robinson2024, refalo2024, halperin2022

### How should weights go up?

- **The app suggests, you decide:** When every set reaches the top of its rep range, it offers the next step.

Not chosen: The app raises it; Only show last time.

Studies: plotkin2022, chaves2024, ferrari2026, kassiano2026-po

### What about light weeks?

- **Offer one when performance drops:** The average of your last three sessions is at least 7% below the three before, on two or more main lifts. A button for a light week is always there too.

Not chosen: Plan one every few weeks; Leave it out.

Studies: coleman2024, pancar2026

### Do you want a rest timer?

- **Starts when you tick a set:** Default length by exercise and goal, shown on the lock screen where the phone allows it.

Not chosen: Only when you tap it; No timer.

Studies: singer2024, men2026, mohan2026

## Recovery

### How should recovery per muscle be shown?

- **A time window and a word:** Says what was measured, including how unsure it is.

Note: The user can rate the effort of every set, and the rating feeds the analysis.

Not chosen: Only a word; Percent bars; Body map.

Studies: moranavarro2017, cornejodaza2024, refalo2023, damas2016-cluster

### What may the estimate change?

- **Only the order of suggestions:** Ready muscles come first. You can always train what you want.

Not chosen: Offer to swap sessions; Nothing.

Studies: yang2018, nosaka2002-repeat

### Should the app ask how you feel?

- **One optional question at the start:** How recovered do you feel, 0 to 10. Off until you switch it on. After five entries it can say "lower than usual for you".

Not chosen: Soreness per muscle; No questions.

Studies: nosaka2002-doms, tolusso2022, saw2016

### How closely should sleep be linked to training?

- **A note, plus your own statistics later:** Explains a weak session after a short night and leaves it out of the trend. Compares your sessions by sleep once there are enough.

Not chosen: Only the note; Adjust the workout.

Studies: craven2022, knowles2018

## Tendons

### How should tendon training appear?

- **Status for two, plain counts for the rest:** Honest about what is known. Other tendons show heavy sets, labelled as carried over from the two that were studied.

Not chosen: The same status for every tendon; A 12-week programme.

Studies: tsai2024, jacobs2025, bohm2015, lazarczuk2022

### How does tendon work get into your week?

- **Fill the gaps in normal workouts:** The plan check says which tendon gets nothing and offers one exercise.

Not chosen: Separate short sessions; You choose per plan.

Studies: jacobs2025, agergaard2026-terex

### Which tendons matter to you?

- **Achilles:** Best evidence. Running, jumping, hiking.
- **Knee: patellar and quadriceps:** Best evidence. Jumping, squatting, landing.

Not chosen: Elbow, inner and outer; Finger flexors; Rotator cuff; Hip: gluteal, hamstring, groin; Sole of the foot.

Studies: haroy2019, andersson2017, gilmore2024

### What should happen when a tendon hurts?

- **Pain diary, information, referral:** A note that is only stored and shown, a help page that is the same for everyone, and a pointer to a physiotherapist. The earlier idea of a rule that reacts to your pain score was dropped, because that would come close to medical software.

Note: Must not turn the app into medical software. The threshold in this option was therefore dropped, see regulatory.md.

Not chosen: Warning signs only; Rehab programmes per diagnosis.

Studies: challoumas2023, breda2021, riel2023

### What should the app say about collagen?

- **A neutral fact card when you log it:** Both sides in three lines, with the studies.

Not chosen: A reminder an hour before training; Nothing.

Studies: bischof2024, nulty2025-men, miyamoto2025, balshaw2023

## Stretching and mobility

### What role should stretching have?

- **A goal for the muscles you pick:** Choose one to three places where you want more range. Everything else stays quiet, and full-range lifting is shown beside the minutes.

Not chosen: A weekly target for the whole body; Just exercises you can add.

Studies: alizadeh2023, warneke2025-delphi, ingram2025-dose

### When do you want to stretch?

- **At the end of a workout:** A block after the last set. Nothing extra to remember.
- **As its own routine:** Follow-along with a hold timer, for evenings or rest days.

Not chosen: In the warm-up.

Studies: warneke2024-forcedeficit, behm2016

### Should the app track your range of motion?

- **Two tests, if you switch them on:** Knee-to-wall for the ankle, straight leg raise for the hamstrings. Every four weeks at most.

Not chosen: Four tests; Not in the first version.

Studies: powden2015-WBLT, neto2015-AKE-SLR

## Food and training together

### Which new insights do you want?

- **Protein for training:** Daily grams per kilogram against 1.6. Most of the benefit is there from 1.2, and the upper band while losing weight is 1.6 to 2.4.
- **Strength while losing weight:** Weight falls, strength holds: the diet is working. From about 500 kcal a day below maintenance, muscle gain stops while strength can still rise.
- **Why the scale jumped:** Marks creatine, a new start in training or a big change in carbs on the weight chart, and keeps those days from skewing your maintenance calories.
- **Caffeine cut-off by dose:** Today the app uses 14:00 for everyone. About 100 mg up to 4 hours before bed did no harm in one trial, while 400 mg did even 12 hours before. The step between is an estimate.

Not chosen: Fuel for long sessions; Eating more since training.

Studies: morton2018, murphy2022, pashayee2024, hultman1996, gardiner2025, gardiner2023, king2022

### What happens to today's Protein Distribution card?

- **Replace it with the daily total:** The split stays as one small line: "lowest meal: breakfast, 9 g".

Not chosen: Keep it, drop the verdict; Keep both cards.

Studies: trommelen2023, deleon2024, hudson2017, yasuda2020

### How much of a workout should be added to your calories?

- **50% as the default:** Middle of the range, simple. A judgement, not a measured value. You keep your current setting until you change it.

Note: Can be switched on and off and set in percent.

Not chosen: Depends on your goal; Stay at 100%; Never add workout calories.

Studies: careau2021, pontzer2026, howard2025, yegian2026

### Which calorie number counts for a lifting session?

- **The app's own estimate:** From body weight, duration and type of session. The watch value is shown beside it.

Not chosen: The watch; No calories for lifting.

Studies: yun2026, herrmann2024, lambe2026

### Should training days have different goals?

- **Same goal every day, weekly average shown:** Simplest. One day over does not matter if the week fits.

Not chosen: Optional shift, same weekly sum; Automatic high and low days.

Studies: peos2021, henselmans2022

### How careful should maintenance calories be?

- **28 days, with a range:** Steadier. Adds a note for the first 3 to 4 weeks after you start training or creatine.

Not chosen: Keep 14 days, add the range; Leave it as it is.

Studies: hallchow2011, schytz2023, damas2016

### Should the app compare your own food and training?

- **Three comparisons, once there is enough data:** Short against normal sleep, training fasted or fed, and with or without caffeine. Nothing else.

Not chosen: A guided self-test; No personal comparisons.

Studies: rothschild2024, grgic2020, craven2022

### Should the app speak up when you eat too little for your training?

- **One calm note, once a month at most:** Only when weight falls fast, training is frequent and the log is complete. Can be switched off.

Not chosen: Only a help article; An energy availability score.

Studies: mountjoy2023, lieberman2018, moody2025, levinson2017

## Studies, motivation and connections

### How should studies appear in the app?

- **One line under each hint:** Certainty and number of studies. Tap for the list with links.

Not chosen: Certainty always visible, studies unfolded; In a help guide.

### What should keep you going?

- **A weekly goal that waits for you:** "2 of 3 this week." A missed session stays next in line, without a red mark.

Not chosen: A day or week streak; Just the log.

Studies: milkman2021, mazeas2022, ingalls2026

### What should it connect to?

- **Write workouts to Apple Health and Health Connect:** Duration, type and effort, plus full sets on Android.
- **Match workouts from the watch:** Links the imported workout to your logged session, so calories count once.

Note: Extended by the user: all workouts are tracked with the Apple Watch, so import, export and heart rate come in phase 2. See health.md.

Not chosen: Import my history from Strong or Hevy.

### Do you want to log sets on the watch?

- **Later, once the phone works well:** Phone first, then the watch with one set at a time and the rest timer.

Note: Changed by the user on the same day: the Apple Watch app becomes phase 4. See health.md.

Not chosen: In the first app version; No.

### What may the assistant do with training?

- **Read plans and history:** "What did I neglect this month?"
- **Log workouts:** "Bench 3 × 8 at 60, then rows."
- **Create and change plans:** Checked by the same fixed rules as your own plans, and you confirm before it saves.

Not chosen: Only over MCP, not in the app chat; Nothing.

### Do you want optional prevention blocks?

- **Offer them by sport and age, off by default:** Names who was studied. For example a groin block for football, balance from age 65.

Not chosen: Leave them out; Suggest them to everyone.

Studies: haroy2019, gu2026, sherrington2019, liddle2024
