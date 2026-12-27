package stats

import (
	"cmp"
	"math"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/intl"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// Ranking of foods by how well they close a nutrient shortfall.

// ScoringGap is NutrientGapInput.
type ScoringGap struct {
	Key   string `json:"key"`
	Unit  string `json:"unit"`
	Label string `json:"label"`
	// DeficitPerDay is what is still to close; zero or less is no target.
	DeficitPerDay float64 `json:"deficitPerDay"`
	// Target is the reference value, the yardstick of density.
	Target float64 `json:"target"`
	// DeficitFraction is the severity, 0 to 1, which weights several nutrients.
	DeficitFraction float64 `json:"deficitFraction"`
}

type ScoredNutrient struct {
	Key                string   `json:"key"`
	Unit               string   `json:"unit"`
	AmountPerServing   float64  `json:"amountPerServing"`
	PerHundredKcal     *float64 `json:"perHundredKcal"`
	PctOfGap           float64  `json:"pctOfGap"`
	PctOfTarget        float64  `json:"pctOfTarget"`
	ServingsToCloseGap *float64 `json:"servingsToCloseGap"`
	KcalToCloseGap     *float64 `json:"kcalToCloseGap"`
}

type ScoredCandidate struct {
	Candidate
	PerNutrient     []ScoredNutrient `json:"perNutrient"`
	Closure         float64          `json:"closure"`
	Density         float64          `json:"density"`
	HabitMultiplier float64          `json:"habitMultiplier"`
	RecentlyUsed    bool             `json:"recentlyUsed"`
	// Practical is false when closing the gap would take an implausible number of
	// servings or calories.
	Practical bool `json:"practical"`
	// CaloriesPerGapClosed is +Inf when no gap can be closed.
	CaloriesPerGapClosed float64 `json:"caloriesPerGapClosed"`
	Score                float64 `json:"score"`
}

type ScoringContext struct {
	// AvgCalories is the user's mean daily intake.
	AvgCalories float64 `json:"avgCalories"`
	Today       string  `json:"today"`
	// RecentDays is 30 when nil.
	RecentDays *float64 `json:"recentDays"`
}

const (
	negligibleKcal        = 5
	closureWeight         = 0.6
	densityWeight         = 0.4
	maxPracticalServings  = 10
	maxPracticalKcalShare = 0.5
)

// daysApart is NaN where a date cannot be read.
func daysApart(from, to string) float64 {
	a, okA := js.ParseDate(from)
	b, okB := js.ParseDate(to)
	if !okA || !okB {
		return math.NaN()
	}
	return js.Round((js.Millis(b) - js.Millis(a)) / 86_400_000)
}

// ScoreCandidates is scoreNutrientCandidates.
func ScoreCandidates(candidates []Candidate, gaps []ScoringGap, ctx ScoringContext) []ScoredCandidate {
	targets := slices.DeleteFunc(slices.Clone(gaps), func(g ScoringGap) bool { return !(g.DeficitPerDay > 0) })
	scored := []ScoredCandidate{}
	if len(targets) == 0 {
		return scored
	}
	recentDays := 30.0
	if ctx.RecentDays != nil {
		recentDays = *ctx.RecentDays
	}
	weightTotal := 0.0
	for _, g := range targets {
		weightTotal += g.DeficitFraction
	}

	for _, c := range candidates {
		s := ScoredCandidate{Candidate: c, PerNutrient: []ScoredNutrient{}}
		calories := c.CaloriesPerServing
		for _, gap := range targets {
			weight := 1 / float64(len(targets))
			if weightTotal > 0 {
				weight = gap.DeficitFraction / weightTotal
			}
			var amount float64
			if c.Amounts != nil {
				amount, _ = c.Amounts.Get(gap.Key).(float64)
			}
			if amount <= 0 {
				continue
			}
			// Closing more than the whole gap is worth no more than closing it.
			closeShare := min(1, amount/gap.DeficitPerDay)
			// Density is judged against what a whole day of this user's eating would
			// need, and saturated so that denser always scores higher but a trace
			// calorie spice cannot run away with the list.
			negligible := calories < negligibleKcal
			var perHundred *float64
			if !negligible {
				v := amount / (calories / 100)
				perHundred = &v
			}
			refDensity := 0.0
			if ctx.AvgCalories > 0 {
				refDensity = gap.Target / (ctx.AvgCalories / 100)
			}
			ratio := 0.0
			if refDensity > 0 && perHundred != nil {
				ratio = *perHundred / refDensity
			}
			density := 1.0
			if !negligible {
				density = ratio / (1 + ratio)
			}
			s.Closure += float64(weight * closeShare)
			s.Density += float64(weight * density)

			servings := gap.DeficitPerDay / amount
			kcal := float64(servings * calories)
			ofTarget := 0.0
			if gap.Target > 0 {
				ofTarget = float64(float64(amount/gap.Target) * 100)
			}
			s.PerNutrient = append(s.PerNutrient, ScoredNutrient{
				Key: gap.Key, Unit: gap.Unit, AmountPerServing: amount, PerHundredKcal: perHundred,
				PctOfGap: float64(float64(amount/gap.DeficitPerDay) * 100), PctOfTarget: ofTarget,
				ServingsToCloseGap: &servings, KcalToCloseGap: &kcal,
			})
		}

		s.RecentlyUsed = c.LastLoggedDate != nil && daysApart(*c.LastLoggedDate, ctx.Today) <= recentDays
		// Bounded at 1.35 so that familiarity only re-ranks near ties.
		favorite, recent := 0.0, 0.0
		if c.IsFavorite {
			favorite = 0.15
		}
		if s.RecentlyUsed {
			recent = 0.1
		}
		s.HabitMultiplier = 1 + favorite + recent + float64(0.1*min(1, js.Log10(float64(1+c.TimesLogged))/2))

		// An equally good food the user has beats one they would have to add.
		penalty := 1.0
		if c.Kind == "catalog" {
			penalty = 0.9
		}
		base := float64(closureWeight*s.Closure) + float64(densityWeight*s.Density)

		var cheapest *float64
		for _, d := range s.PerNutrient {
			if d.ServingsToCloseGap != nil && (cheapest == nil || *d.ServingsToCloseGap < *cheapest) {
				cheapest = d.ServingsToCloseGap
			}
		}
		s.CaloriesPerGapClosed = math.Inf(1)
		if cheapest != nil {
			cost := float64(*cheapest * calories)
			s.CaloriesPerGapClosed = cost
			s.Practical = *cheapest <= maxPracticalServings && cost <= float64(maxPracticalKcalShare*ctx.AvgCalories)
		}
		slices.SortStableFunc(s.PerNutrient, func(a, b ScoredNutrient) int { return sign(b.PctOfGap - a.PctOfGap) })
		s.Score = float64(float64(base*s.HabitMultiplier) * penalty)
		if s.Score > 0 {
			scored = append(scored, s)
		}
	}

	slices.SortStableFunc(scored, func(a, b ScoredCandidate) int {
		return cmp.Or(sign(b.Score-a.Score), sign(a.CaloriesPerGapClosed-b.CaloriesPerGapClosed),
			b.TimesLogged-a.TimesLogged, intl.LocaleCompare(a.Name, b.Name))
	})
	return scored
}

// sign is what a comparator's number means to sort: NaN is no difference.
func sign(d float64) int {
	switch {
	case d > 0:
		return 1
	case d < 0:
		return -1
	}
	return 0
}
