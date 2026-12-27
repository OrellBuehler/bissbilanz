package analytics

type IntakeDay struct {
	Value    *float64
	Measured bool
}

type IntakeEstimate struct {
	Avg        float64 `json:"avg"`
	Days       int     `json:"days"`
	LowerBound bool    `json:"lowerBound"`
}

// EstimateIntake is intakeEstimate; false when nothing can be said.
func EstimateIntake(days []IntakeDay, supplemented bool) (IntakeEstimate, bool) {
	var measured []float64
	sum := 0.0
	for _, day := range days {
		if day.Value != nil {
			sum += *day.Value
			if day.Measured {
				measured = append(measured, *day.Value)
			}
		}
	}
	if supplemented && len(days) > 0 {
		floor := sum / float64(len(days))
		if len(measured) == 0 || floor > mean(measured) {
			return IntakeEstimate{floor, len(days), true}, true
		}
	}
	if len(measured) == 0 {
		return IntakeEstimate{}, false
	}
	return IntakeEstimate{mean(measured), len(measured), false}, true
}

// LowerBoundVerdict is lowerBoundVerdict.
func LowerBoundVerdict(verdict, referenceType string) string {
	reached := LikelyAdequate
	if referenceType == TypeCDRR {
		reached = AboveLimit
	}
	if verdict == reached {
		return verdict
	}
	return NoConclusion
}
