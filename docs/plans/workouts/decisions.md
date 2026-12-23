# Workout module: open decisions

45 questions with their options. "Recommended" is the proposal, not a decision. Study ids refer to `data/evidence.json`; questions marked with a star matter most.

## What it is for

### ★ What should training in the app help with first?

The goal changes the numbers. Muscle size follows weekly sets, strength follows heavy practice, and health needs surprisingly little. Several answers possible. [currier2026-acsm, pelland2026]

- **Build muscle** (recommended): About 10 to 20 weekly sets per muscle, 5 to 30 reps, close to failure.
- **Get stronger**: 2 to 3 heavy sets per main lift, two or three times a week, at 80% of your maximum or more.
- **Stay healthy with little time** (recommended): Two days a week for all major muscles. This is the guideline minimum.
- **Keep muscle while losing fat** (recommended): Links most directly to your food log: protein, size of the deficit, strength trend.
- **Robust tendons and joints** (recommended): Heavy, slow loading for chosen tendons, over months.
- **Move better**: Range of motion as a goal of its own, with stretching time per muscle.

### Which activities besides lifting should count?

This decides which tendons and muscles deserve default attention, and whether a session needs distance and heart rate. Name your sports in the note. Several answers possible.

- **Running or hiking**: Calf, Achilles and shin load.
- **Cycling or swimming**: Endurance load with little tendon impact.
- **Climbing or bouldering**: Finger flexors and elbows need their own plan.
- **Kitesurfing or other board sports**: Grip, elbows, trunk, knees and ankles.
- **Team or racket sports**: Sprint and change of direction: hamstrings, groin, elbow.
- **Only lifting for now**: Cardio stays a calorie number imported from Apple Health or Health Connect.

### ★ Where should training live?

The phone bar is fixed today: Today, Foods, Log, Insights, More. The iOS and Android apps already let you choose their middle tabs.

- **Inside More, plus a row on Today**: Nothing moves. Today shows the next session; everything else is one tap deeper.
- **A Training tab you can switch on** (recommended): Whoever trains swaps it in for Foods or Insights. Whoever does not never sees it.
- **Through the round plus button**: One button logs everything: food, workout, stretch. Fast, but it adds a tap to every meal you log.

### ★ In which order should it reach your devices?

iOS can only be compiled in CI and takes 40 to 95 minutes per run. The project rule is to ship both apps together or name the one that waits.

- **Web first, then both apps** (recommended): You try the plan builder and the numbers after the first phase, and changes are still cheap.
- **All three with every phase**: Same features everywhere from day one. Each phase takes roughly three times the work before you can use it.
- **One phone app first**: Logging happens in the gym, so the phone matters most. Say in the note whether iOS or Android.

## Exercises and muscles

### ★ How should targeted muscles look?

A body map is quick to read but hides exact numbers. The app's style uses colour sparingly, so shading stays in ink and only gaps get a colour. This map is MIT-licensed and can be recoloured on all three platforms.

- **Body map**: Darker means more weekly sets. Amber means little trained.
- **Ledger bars**: Exact sets against your target line. No map to draw or maintain.
- **Map on top, bars below** (recommended): The map shows where, the bars show how much. Exercise and plan pages use a small map only.

### Which body map should we draw?

Both are MIT-licensed. The finer one can show what the evidence separates: front, side and rear shoulder, lats, upper chest, the side of the hip.

- **17 muscles, male and female figure**: Looks better and follows the profile. Shoulders are one block and lats are part of the upper back, so the list below has to carry that detail.
- **28 muscles, one neutral figure**: Matches the muscle list below. Plainer drawing, and a very young package, so we would copy the shapes into the app.
- **Redraw our own** (recommended): Start from the better-looking figure and split shoulders, lats and side hip ourselves. Costs design time once, then fits the list and the app's style.

### How finely should muscles be split?

Growth data support some splits, such as the two calf muscles, or the large and the side glute. Other splits are only convention. [kinoshita2023, attarieh2026, kinoshita2026]

- **12 simple groups**: Quick to read. Hides the side glute, both calf muscles and front against side shoulder.
- **24 groups, 18 switched on** (recommended): Neck, forearms, shins, rotator cuff, hip flexors and pelvic floor are there if you want them. Sub-regions open on tap.
- **Every head**: Over 30 entries. Looks scientific, but most of the detail has no growth data behind it.

### How should indirect work count?

Same sample week in all three: 8 sets of bench press and 3 sets of triceps pushdowns. In the largest analysis, counting indirect sets as half fitted muscle growth best. The half is still a convention, not a measured value. [pelland2026, remmert2026]

- **Half a set** (recommended): The app shows the split, so you can always see why.
- **Only direct sets**: Strict. Pushes you towards isolation work you may not need.
- **Every set counts fully**: Simple, but overstates arms and shoulders and hides real gaps.

### ★ When is a muscle neglected?

Strength ratios and the popular 10 to 15% left-right limit are not validated injury predictors. What a log can honestly show is little work. Below about 4 weekly sets growth becomes hard to measure in studies, though even single sets do something. The 4 comes from the authors' preprint and rests on few muscles. [pelland2026, kellis2023, parkinson2021]

- **Fewer than 4 sets a week** (recommended): Averaged over the last 4 weeks. Below that, studies can hardly measure growth. A fact from your log, no judgement.
- **Below your own target**: You set a target per muscle. More work to set up, and it catches smaller gaps.
- **Out of balance with its counterpart**: Push against pull, front against back. Familiar from other apps, but the ratios hardly predict injury.

### Where should the exercises come from?

I counted the open sources. None has everything: calf work on a slope, Spanish squats and hangboard holds are missing from all of them, so tendon exercises are ours to write either way.

- **Our own list of about 200, from public-domain text** (recommended): Starts from free-exercise-db (897 exercises, English, public domain). We write the German and our own muscle links, each marked as measured or anatomical. You can always add your own.
- **Import wger**: 988 exercises, 638 with German. Entries need a credit each, stay under CC BY-SA, and 160 have no main muscle.
- **The biggest list we can get**: More to search through, more duplicates and weak muscle data. Neglect analytics would rest on it.
- **Only exercises I add myself**: You name them and pick the muscles. Quick to build, no licence questions, more typing.

### How should an exercise be shown?

The public-domain exercise photos have unclear rights, so they are out.

- **Open line drawings** (recommended): 562 drawings that take the app's ink colour. CC BY-SA, so they need a credit page. They are AI-generated and human-reviewed. How that licence fits app stores is not fully settled.
- **Body map and text only**: No picture rights at all. Fine if you know the exercises, thin if you do not.
- **Our own drawings**: Clear rights and one style. Costs money or a lot of time for about 200 exercises. Tendon and stretch drawings could come first.

## Building and following a plan

### ★ How should a plan repeat?

As far as studies can tell, all three reach the same result if the weekly sets match. The difference is what happens when you miss a day. [ramoscampo2024-b, pelland2026]

- **Fixed weekdays**: Works with the reminders the app already has. A missed Monday stays missed or has to be moved.
- **Next one up**: A, B, C, A … in order, whenever you train. Nothing is ever missed, but a week has no fixed shape.
- **You choose per plan** (recommended): Weekdays or rotation. A bit more to build, and the reminder rule exists already for the weekday kind.

### How do you want to build a plan?

Each way ends in the same editor, so this is about the starting points we build first. Several answers possible.

- **Empty editor with live checks** (recommended): Add exercises and watch the weekly sets per muscle change as you go.
- **Start from a template** (recommended): Full body, upper / lower, push / pull / legs, two-day minimum. Then change anything.
- **Answer a few questions**: Goal, days, minutes, equipment, sore spots. The app fills the plan by fixed rules you can read.
- **Ask the assistant**: Build or change a plan in chat or from Claude over MCP. The chat's tool list is full today, so it needs room made first.

### How should the app judge a plan?

Several single checks have evidence behind them. Nobody has validated one overall score. [kellis2023, remmert2026, currier2026-acsm]

- **Named checks** (recommended): Each says what it looked at and links its studies. Hints, never blocks.
- **Checks with a summary**: Same list, summed up as 5 of 7. Easier to scan, slightly gamified.
- **A score from 0 to 100**: Looks precise. No study supports the weights behind such a number.

### ★ How do you log sets in the gym?

You do this 15 to 25 times per session with one hand, so it decides whether you keep using it.

- **Table** (recommended): All sets of an exercise at once, last time beside each. Tick to finish.
- **One set at a time**: Big numbers and one button. Best with sweaty hands and on the watch, slower to look back.
- **Table, with a focus view**: Table as the default and the big view behind one tap. More to build on three platforms.

### Should you log how hard a set was?

Growth is slightly better near failure, but stopping 1 to 3 reps short works about as well. On average people have one rep more left than they think, and a single guess can be off by several. [robinson2024, refalo2024, halperin2022]

- **One tap after the last set** (recommended): 0, 1–2 or 3+ reps left. Enough for weight suggestions and the recovery window. Skipping it is fine.
- **Reps left for every set**: Most exact and most work. Useful if you already train this way.
- **One question per exercise**: Too easy, right, too hard. Quick and rough.
- **Not at all**: Only weight and reps. The app cannot tell a warm-up from a hard set unless you mark it.

### How should weights go up?

Adding reps and adding weight work equally well. Without any progression beginners still grow, but less, probably because the sets become too easy after some weeks. [plotkin2022, chaves2024, ferrari2026, kassiano2026-po]

- **The app suggests, you decide** (recommended): When every set reaches the top of its rep range, it offers the next step.
- **The app raises it**: Next session is already filled in with the new weight. Less thinking, more surprises.
- **Only show last time**: No advice. You keep the plan in your head.

### What about light weeks?

A popular rule says to take a light week every 4 to 8 weeks. In one 9-week trial a full week off in the middle brought no benefit, and leg strength possibly rose a little less. [coleman2024, pancar2026]

- **Offer one when performance drops** (recommended): The average of your last three sessions is at least 7% below the three before, on two or more main lifts. A button for a light week is always there too.
- **Plan one every few weeks**: Predictable, and popular. Not supported by the evidence so far.
- **Leave it out**: You decide yourself and the app stays quiet.

### Do you want a rest timer?

90 seconds is enough for size as far as studies can tell, and under 60 seconds may cost a little. About 3 minutes for heavy lifts is convention. On Android a running timer needs a change to the app's notification rules. [singer2024, men2026, mohan2026]

- **Starts when you tick a set** (recommended): Default length by exercise and goal, shown on the lock screen where the phone allows it.
- **Only when you tap it**: Quieter. Easy to forget.
- **No timer**: Saves work on all platforms. The app can still show time since your last set.

## Recovery

### ★ How should recovery per muscle be shown?

The estimate would use sets, reps left, how new the exercise is and the hours since. Most of its table rests on measurements, but in groups of only 10 to 26 trained people, and nobody has tested the table as a whole. [moranavarro2017, cornejodaza2024, refalo2023, damas2016-cluster]

- **A time window and a word** (recommended): Says what was measured, including how unsure it is.
- **Only a word**: Calmest. No hours to compare or argue with.
- **Percent bars**: Familiar from Fitbod and JEFIT. No study supports the numbers.
- **Body map**: Same estimate as the window, shaded on the figure. Darker is more tired.

### What may the estimate change?

Two small trials found no harm in training a muscle again before it is fully recovered, as long as the weekly sets stayed the same. So nothing needs to be locked. [yang2018, nosaka2002-repeat]

- **Only the order of suggestions** (recommended): Ready muscles come first. You can always train what you want.
- **Offer to swap sessions**: "Legs are still recovering. Do Pull today?" Helpful for some, one more prompt for others.
- **Nothing**: Pure information.

### Should the app ask how you feel?

Soreness is a poor sign of whether a muscle is ready. Your own rating of recovery is more useful, if it is compared only with your usual level. [nosaka2002-doms, tolusso2022, saw2016]

- **One optional question at the start** (recommended): How recovered do you feel, 0 to 10. Off until you switch it on. After five entries it can say "lower than usual for you".
- **Soreness per muscle**: More taps, and it would only add a hint to start lighter.
- **No questions**: The app learns from your performance alone.

### How closely should sleep be linked to training?

You already log sleep. After a short night maximal strength changes little, about 3% and not certain. Sets with many reps may suffer more. People differ a lot. [craven2022, knowles2018]

- **A note, plus your own statistics later** (recommended): Explains a weak session after a short night and leaves it out of the trend. Compares your sessions by sleep once there are enough.
- **Only the note**: No statistics, less to build.
- **Adjust the workout**: Fewer sets after a short night. Sounds sensible, but nobody has tested it.

## Tendons

### ★ How should tendon training appear?

Good data exist for the Achilles and the patellar tendon only. In a trial with 2.5 to 5 sessions a week the split made no difference. The lowest useful dose is unknown, so the status only asks for heavy sets in 3 of the last 4 weeks. [tsai2024, jacobs2025, bohm2015, lazarczuk2022]

- **Status for two, plain counts for the rest** (recommended): Honest about what is known. Other tendons show heavy sets, labelled as carried over from the two that were studied.
- **The same status for every tendon**: Looks complete. Claims more than the studies show for shoulder, elbow, hip and fingers.
- **A 12-week programme**: Pick a tendon, follow a block with weeks and a finish line. Motivating, and the progress shown is what you did, not what the tendon did.

### How does tendon work get into your week?

Heavy squats and leg presses already load the patellar tendon. The Achilles only counts from loaded calf raises, which many plans leave out. [jacobs2025, agergaard2026-terex]

- **Fill the gaps in normal workouts** (recommended): The plan check says which tendon gets nothing and offers one exercise.
- **Separate short sessions**: 10 to 15 minutes, two or three times a week. Visible and simple, and more appointments to keep.
- **You choose per plan**: Gap filling as the default and separate sessions for those who want them.

### Which tendons matter to you?

This decides which exercises we write first. Several answers possible. [haroy2019, andersson2017, gilmore2024]

- **Achilles** (recommended): Best evidence. Running, jumping, hiking.
- **Knee: patellar and quadriceps** (recommended): Best evidence. Jumping, squatting, landing.
- **Elbow, inner and outer**: Climbing, rackets, kite bar, pull-ups. Dose is carried over from other tendons.
- **Finger flexors**: Climbing. Strength gains are shown, tendon change is not.
- **Rotator cuff**: Overhead and throwing. Prevention programmes have mixed results.
- **Hip: gluteal, hamstring, groin**: Running and football. The Copenhagen exercise lowered groin problems in male footballers.
- **Sole of the foot**: Running and long days standing.

### ★ What should happen when a tendon hurts?

Exercise for three months or more is the first choice for painful tendons, but no programme is clearly best. EU guidance counts personalised rehab exercises for a condition as medical device software. Fitness apps are not. Switzerland's 2021 leaflet follows the same line. A newer one from April 2026 is reported, and I could not open it. [challoumas2023, breda2021, riel2023]

- **Pain diary, information, referral** (recommended): Rate pain 0 to 10 per exercise. From 6, or after three painful sessions in a row, the app suggests a pause and a check-up. Warning signs are always listed.
- **Warning signs only**: Safest and smallest. No help if you do have pain.
- **Rehab programmes per diagnosis**: Most helpful, and very likely a medical device in the EU and Switzerland, with certification and liability. I advise against it.

### What should the app say about collagen?

Small trials mostly show slightly thicker or stiffer tendons with 5 to 30 g. The largest training trial, with 39 men, found no extra effect. Nobody has shown fewer injuries. [bischof2024, nulty2025-men, miyamoto2025, balshaw2023]

- **A neutral fact card when you log it** (recommended): Both sides in three lines, with the studies.
- **A reminder an hour before training**: Popular advice. It would suggest a benefit that is not established.
- **Nothing**: No risk of overselling, but you will wonder.

## Stretching and mobility

### ★ What role should stretching have?

The gain levels off at about 10 minutes per muscle per week. About 5 minutes already helps. How much dose matters is still disputed. [alizadeh2023, warneke2025-delphi, ingram2025-dose]

- **A goal for the muscles you pick** (recommended): Choose one to three places where you want more range. Everything else stays quiet, and full-range lifting is shown beside the minutes.
- **A weekly target for the whole body**: Familiar from other apps. Most of those minutes have no proven benefit.
- **Just exercises you can add**: Stretches sit in plans and get logged. No minutes, no targets.

### When do you want to stretch?

Holds of 60 seconds or more per muscle right before heavy lifting can cost some strength. For jumps and sprints the studies disagree. Shorter holds in a normal warm-up do not matter. Several answers possible. [warneke2024-forcedeficit, behm2016]

- **At the end of a workout** (recommended): A block after the last set. Nothing extra to remember.
- **As its own routine** (recommended): Follow-along with a hold timer, for evenings or rest days.
- **In the warm-up**: Short holds only. The app shows a hint at 60 seconds or more.

### Should the app track your range of motion?

Simple home tests work if small changes are ignored: about 2 cm for knee-to-wall and 7 degrees for the straight leg raise. [powden2015-WBLT, neto2015-AKE-SLR]

- **Two tests, if you switch them on** (recommended): Knee-to-wall for the ankle, straight leg raise for the hamstrings. Every four weeks at most.
- **Four tests**: Adds sit-and-reach and a shoulder reach. Less is known about their error when you test yourself.
- **Not in the first version**: Less to build, and no way to see a result.

## Food and training together

### ★ Which new insights do you want?

Each card would show its sample size and its studies, like the insights you have now. Several answers possible. [morton2018, murphy2022, pashayee2024, hultman1996, gardiner2025, gardiner2023, king2022]

- **Protein for training** (recommended): Daily grams per kilogram against 1.6. Most of the benefit is there from 1.2, and the upper band while losing weight is 1.6 to 2.4.
- **Strength while losing weight** (recommended): Weight falls, strength holds: the diet is working. From about 500 kcal a day below maintenance, muscle gain stops while strength can still rise.
- **Why the scale jumped** (recommended): Marks creatine, a new start in training or a big change in carbs on the weight chart, and keeps those days from skewing your maintenance calories.
- **Caffeine cut-off by dose** (recommended): Today the app uses 14:00 for everyone. About 100 mg up to 4 hours before bed did no harm in one trial, while 400 mg did even 12 hours before. The step between is an estimate.
- **Fuel for long sessions**: Speaks up only when a session over 45 minutes follows 8 hours or more without food, or for cardio over an hour.
- **Eating more since training**: New exercisers eat about 90 to 125 kcal more a day in trials. Compares your 3 weeks before and after the start.

### What happens to today's Protein Distribution card?

Your card scores how evenly you spread protein. That idea rests mostly on short-term measurements in few people. While dieting, two trials found no effect of the spread. One small muscle-gain trial leaned towards more protein at breakfast. The daily total matters most. [trommelen2023, deleon2024, hudson2017, yasuda2020]

- **Replace it with the daily total** (recommended): The split stays as one small line: "lowest meal: breakfast, 9 g".
- **Keep it, drop the verdict**: Shows the split without calling meals too low.
- **Keep both cards**: Two protein cards that can disagree.

### ★ How much of a workout should be added to your calories?

Today the default is 100%. Good studies put the share that really adds to your daily burn anywhere from about 30% to all of it, and the newest ones contradict each other. The bars show the same 300 kcal workout. [careau2021, pontzer2026, howard2025, yegian2026]

- **50% as the default** (recommended): Middle of the range, simple. A judgement, not a measured value. You keep your current setting until you change it.
- **Depends on your goal**: 30% while losing, 75% while holding or gaining. Closer to the studies, harder to explain.
- **Stay at 100%**: Nothing changes. Highest risk of eating back calories that were never extra.
- **Never add workout calories**: Calmest. Long endurance days are then under-fuelled.

### Which calorie number counts for a lifting session?

In a 2026 test with calorimetry, a lifting session burned 140 kcal. Three of four watches showed 252 to 300. For running, watches are much closer. [yun2026, herrmann2024, lambe2026]

- **The app's own estimate** (recommended): From body weight, duration and type of session. The watch value is shown beside it.
- **The watch**: Matches Apple Health, and roughly doubles what is counted.
- **No calories for lifting**: Only cardio counts. Honest and simple. Loses 100 to 300 kcal on hard days.

### Should training days have different goals?

No study shows that eating more on training days beats the same weekly amount spread evenly. [peos2021, henselmans2022]

- **Same goal every day, weekly average shown** (recommended): Simplest. One day over does not matter if the week fits.
- **Optional shift, same weekly sum**: For example 200 kcal from rest days to training days, as carbs. For hungry training days, not for results.
- **Automatic high and low days**: Popular as carb cycling. Suggests a benefit nobody has shown.

### How careful should maintenance calories be?

Today the estimate uses 14 days. Published modelling needs more than 28 days of weighing for an error under 300 kcal a day, and new training adds water that looks like weight gain. [hallchow2011, schytz2023, damas2016]

- **28 days, with a range** (recommended): Steadier. Adds a note for the first 3 to 4 weeks after you start training or creatine.
- **Keep 14 days, add the range**: Reacts faster, and honestly shows how rough it is.
- **Leave it as it is**: One number. After a training start it can be wrong by a few hundred kcal.

### Should the app compare your own food and training?

Strength normally varies by 3 to 6% between days, more than most food effects. An honest personal comparison needs about 15 sessions on each side, so months of data. [rothschild2024, grgic2020, craven2022]

- **Three comparisons, once there is enough data** (recommended): Short against normal sleep, training fasted or fed, and with or without caffeine. Nothing else.
- **A guided self-test**: The app draws which sessions get coffee and which do not. The strongest proof you can get about yourself. Needs about 24 sessions and some discipline.
- **No personal comparisons**: Only what studies show in general.

### Should the app speak up when you eat too little for your training?

Risk rises gradually, and there is no sharp line. Tracking apps are also linked with disordered eating, although trials in low-risk people did not show that tracking causes it. [mountjoy2023, lieberman2018, moody2025, levinson2017]

- **One calm note, once a month at most** (recommended): Only when weight falls fast, training is frequent and the log is complete. Can be switched off.
- **Only a help article**: No false alarms. Almost nobody at risk will read it.
- **An energy availability score**: Looks precise, but the inputs cannot carry it. I advise against it.

## Studies, motivation and connections

### ★ How should studies appear in the app?

Today the app has no way to show a source. Whatever you pick, the study list from this page becomes a data file the app can use.

- **One line under each hint** (recommended): Certainty and number of studies. Tap for the list with links.
- **Certainty always visible, studies unfolded**: Nothing hidden. Makes every hint three times as tall.
- **In a help guide**: Quiet screens, and one long page with all studies by topic.

### What should keep you going?

Game elements raise activity a little and fade. In a trial with 54 programmes, rewarding people for coming back after a missed workout was among the best. [milkman2021, mazeas2022, ingalls2026]

- **A weekly goal that waits for you** (recommended): "2 of 3 this week." A missed session stays next in line, without a red mark.
- **A day or week streak**: Motivating for some. In one study, some streak runners kept running while injured.
- **Just the log**: No goals and no counters.

### What should it connect to?

Apple Health has no type for sets, reps or weight, so our database stays the source. Health Connect can store them, in a preview version the Android app already uses. Strava bans use of its data in AI applications, so I would skip it. Several answers possible.

- **Write workouts to Apple Health and Health Connect** (recommended): Duration, type and effort, plus full sets on Android.
- **Match workouts from the watch** (recommended): Links the imported workout to your logged session, so calories count once.
- **Import my history from Strong or Hevy**: By CSV file. Say in the note which app you use now.

### Do you want to log sets on the watch?

Lost sets and sync trouble on the watch are a top complaint about Strong and Hevy. The watch apps today have no timers or workout sessions.

- **Later, once the phone works well** (recommended): Phone first, then the watch with one set at a time and the rest timer.
- **In the first app version**: Needs new permissions, a workout session and its own sync on two platforms.
- **No**: The phone is enough.

### What may the assistant do with training?

The in-app chat's tool list is full: 61,955 of 62,000 tokens. New tools mean raising that limit, which costs a bit more per chat, or trimming existing tools. Claude over MCP has no such limit. Training data would then be sent to the AI provider, like food data is today. Several answers possible.

- **Read plans and history** (recommended): "What did I neglect this month?"
- **Log workouts** (recommended): "Bench 3 × 8 at 60, then rows."
- **Create and change plans** (recommended): Checked by the same fixed rules as your own plans, and you confirm before it saves.
- **Only over MCP, not in the app chat**: Leaves the chat limit alone for now.
- **Nothing**: Training stays out of AI.

### Do you want optional prevention blocks?

Balance training lowers falls in older people by about a quarter. Nordic curls and groin exercises helped footballers, mostly men in clubs. For adults who train for fun, a lower injury rate has not been shown. [haroy2019, gu2026, sherrington2019, liddle2024]

- **Offer them by sport and age, off by default** (recommended): Names who was studied. For example a groin block for football, balance from age 65.
- **Leave them out**: Simplest. The exercises are still in the list.
- **Suggest them to everyone**: Costs time without proof of benefit.
