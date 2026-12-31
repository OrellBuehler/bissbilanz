package zod

import (
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

const maxTrainingDocBytes = 128 * 1024

func each(v any, fn func(item any)) {
	items, _ := v.([]any)
	for _, item := range items {
		fn(item)
	}
}

// uniqueIDs collects the ids with a callback, so that nested lists need no copy.
func uniqueIDs(collect func(add func(row any))) bool {
	seen, unique := map[string]bool{}, true
	collect(func(row any) {
		id := str(prop(row, "id"))
		unique = unique && !seen[id]
		seen[id] = true
	})
	return unique
}

func endedNotBeforeStarted(v any) bool {
	return !truthy(prop(v, "endedAt")) ||
		parsedDates(prop(v, "endedAt"), prop(v, "startedAt"), func(ended, started float64) bool { return ended >= started })
}

var _ = refine(
	"c3953607936cb7e8163d29eaa5b5a1041ca518770dc73b6f69fe5388d7fa7025",
	endedNotBeforeStarted,
	"importArchiveSchema.trainingSessions[].refine")

func uniqueSessionItems(v any) bool {
	return uniqueIDs(func(add func(any)) { each(prop(v, "items"), add) })
}

var _ = refine(
	"99713a0a1bd497c4077794f2e3364db0418233fc729b5a473c2af87171d819db",
	uniqueSessionItems,
	"importArchiveSchema.trainingSessions[].doc.refine")

func uniqueSessionSets(v any) bool {
	return uniqueIDs(func(add func(any)) {
		each(prop(v, "items"), func(item any) { each(prop(item, "sets"), add) })
	})
}

var _ = refine(
	"84e53e4bd1f142feb815806cec94fe4d529b3d6145a82c20d846609c723c5060",
	uniqueSessionSets,
	"importArchiveSchema.trainingSessions[].doc#1.refine")

func withinTrainingDocLimit(v any) bool { return len(js.Stringify(v)) <= maxTrainingDocBytes }

var _ = refine(
	"79e8fe2cb58c65460352483f3d479d136de047eb5219cf59d8e809a29b3d8214",
	withinTrainingDocLimit,
	"importArchiveSchema.trainingSessions[].doc#2.refine")

func lowRepsFirst(v any) bool {
	reps, _ := v.([]any)
	if len(reps) < 2 {
		return false
	}
	low, _ := toNumber(reps[0])
	high, _ := toNumber(reps[1])
	return low <= high
}

var _ = refine(
	"94f07921ea6580a72d2bfee0e9f80e86a72de71d4a35e59736af15864cce6efa",
	lowRepsFirst,
	"importArchiveSchema.trainingSessions[].doc.items[].sets[].target.reps#1.refine")

func uniquePlanDays(v any) bool {
	return uniqueIDs(func(add func(any)) { each(prop(v, "days"), add) })
}

var _ = refine(
	"5637c1dee49eeebaccb93fccdd1274a4b31bdf8026eac2a26079737f588e7218",
	uniquePlanDays,
	"importArchiveSchema.trainingPlans[].doc.refine")

func uniquePlanItems(v any) bool {
	return uniqueIDs(func(add func(any)) {
		each(prop(v, "days"), func(day any) { each(prop(day, "items"), add) })
	})
}

var _ = refine(
	"83ff78a9c5c842fc126630c097a70e03af86dc389ca1aa1d646c685b4d4f6f3a",
	uniquePlanItems,
	"importArchiveSchema.trainingPlans[].doc#1.refine")

func endDateNotBeforeStart(v any) bool {
	end := str(prop(v, "endDate"))
	return end == "" || js.Compare(end, str(prop(v, "startDate"))) >= 0
}

var _ = refine(
	"397d9e60169af0ca6fea212b9418b6e4d333fbd2ca7e26e06ed08f61e27e3ff3",
	endDateNotBeforeStart,
	"importArchiveSchema.trainingGoals[].refine")

func isMonday(v any) bool {
	at, ok := jsDate(str(v) + "T00:00:00Z")
	return ok && at.Weekday() == 1
}

var _ = refine(
	"69ccba6f83c3037c755ed2a38ce572b76449e2da3b838a326370fb1a54d92f8b",
	isMonday,
	"importArchiveSchema.trainingGoals[].startDate#2.refine")

func atMost60Muscles(v any) bool {
	muscles, _ := v.(*js.Object)
	return muscles.Len() <= 60
}

var _ = refine(
	"0888fcbc5be70ad50c5afc6e1b5f6e5f610faab2ef39b71d74e8cccd4875bae6",
	atMost60Muscles,
	"importArchiveSchema.trainingGoals[].doc.targets.refine",
	"importArchiveSchema.trainingExercises[].doc.contributions.refine")

func wholeOrHalf(v any) bool { return v == 1.0 || v == 0.5 }

var _ = refine(
	"ec1cff9e41f04135b26cd201c8212ef22fb8a63d86cc66f6d9237619730c2bdd",
	wholeOrHalf,
	"importArchiveSchema.trainingExercises[].doc.contributions.<value>.refine")
