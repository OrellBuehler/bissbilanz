package nutrition

type Totals struct {
	Calories float64 `json:"calories"`
	Protein  float64 `json:"protein"`
	Carbs    float64 `json:"carbs"`
	Fat      float64 `json:"fat"`
	Fiber    float64 `json:"fiber"`
}

func (t Totals) Add(o Totals) Totals {
	return Totals{t.Calories + o.Calories, t.Protein + o.Protein, t.Carbs + o.Carbs, t.Fat + o.Fat, t.Fiber + o.Fiber}
}

func (t Totals) Scale(factor float64) Totals {
	return Totals{t.Calories * factor, t.Protein * factor, t.Carbs * factor, t.Fat * factor, t.Fiber * factor}
}

func (t Totals) Rounded() Totals { return Round(t) }

// Macros are the values of one serving; nil counts as 0.
type Macros struct{ Calories, Protein, Carbs, Fat, Fiber *float64 }

func orZero(p *float64) float64 {
	if p == nil {
		return 0
	}
	return *p
}

// EntryTotals is calculateEntryMacros.
func EntryTotals(m Macros, servings float64) Totals {
	return Totals{orZero(m.Calories), orZero(m.Protein), orZero(m.Carbs), orZero(m.Fat), orZero(m.Fiber)}.Scale(servings)
}

type Goals struct{ CalorieGoal, ProteinGoal, CarbGoal, FatGoal float64 }

type Remaining struct {
	Calories float64 `json:"calories"`
	Protein  float64 `json:"protein"`
	Carbs    float64 `json:"carbs"`
	Fat      float64 `json:"fat"`
}

// RemainingBudget can go below zero.
func RemainingBudget(g Goals, t Totals) Remaining {
	return Remaining{g.CalorieGoal - t.Calories, g.ProteinGoal - t.Protein, g.CarbGoal - t.Carbs, g.FatGoal - t.Fat}
}
