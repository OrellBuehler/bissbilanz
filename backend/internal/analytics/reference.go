package analytics

import (
	"math"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
)

// The reference types of RDAEntry.
const (
	TypeRDA  = "rda"
	TypeAI   = "ai"
	TypeCDRR = "cdrr"
)

type RDAEntry struct {
	NutrientKey   string   `json:"nutrientKey"`
	Unit          string   `json:"unit"`
	RDAMale       float64  `json:"rdaMale"`
	RDAFemale     float64  `json:"rdaFemale"`
	EARMale       *float64 `json:"earMale"`
	EARFemale     *float64 `json:"earFemale"`
	ReferenceType string   `json:"referenceType"`
	Per1000Kcal   *float64 `json:"per1000Kcal"`
	Label         string   `json:"label"`
}

type ReferenceEntry struct {
	RDAEntry
	Source string `json:"source"`
}

func number(v float64) *float64 { return &v }

var NutrientReferenceSets = []string{"us", "ch", "custom"}

const DefaultNutrientReferenceSet = "us"

// NutrientReferenceSet reads anything unknown as the default.
func NutrientReferenceSet(value string) string {
	if slices.Contains(NutrientReferenceSets, value) {
		return value
	}
	return DefaultNutrientReferenceSet
}

// CustomReferenceValue is customReferenceValue; value is what JSON holds.
func CustomReferenceValue(nutrientKey string, value any) (float64, bool) {
	top, known := nutrients.CustomReferenceMax(nutrientKey)
	v, isNumber := value.(float64)
	if !known || !isNumber || math.IsInf(v, 0) || !(v > 0 && v <= top) {
		return 0, false
	}
	return v, true
}

// NutrientReferenceTable is nutrientReferenceTable; custom may be nil.
func NutrientReferenceTable(set string, custom *js.Object) []ReferenceEntry {
	active := NutrientReferenceSet(set)
	table := make([]ReferenceEntry, len(RDAValues))
	for i, us := range RDAValues {
		table[i] = ReferenceEntry{us, "us"}
		switch active {
		case "ch":
			if j := slices.IndexFunc(SwissReferenceValues, func(e RDAEntry) bool { return e.NutrientKey == us.NutrientKey }); j >= 0 {
				table[i] = ReferenceEntry{SwissReferenceValues[j], "ch"}
			}
		case "custom":
			if custom == nil || !custom.Has(us.NutrientKey) {
				continue
			}
			value, ok := CustomReferenceValue(us.NutrientKey, custom.Get(us.NutrientKey))
			if !ok {
				continue
			}
			entry := us
			entry.RDAMale, entry.RDAFemale = value, value
			entry.EARMale, entry.EARFemale, entry.Per1000Kcal = nil, nil, nil
			if entry.ReferenceType != TypeCDRR {
				entry.ReferenceType = TypeAI
			}
			table[i] = ReferenceEntry{entry, "custom"}
		}
	}
	return table
}

// The verdicts of assessAdequacy.
const (
	LikelyAdequate   = "likely_adequate"
	Uncertain        = "uncertain"
	LikelyInadequate = "likely_inadequate"
	NoConclusion     = "no_conclusion"
	AboveLimit       = "above_limit"
	DependsOnSex     = "depends_on_sex"
)

type NutrientReference struct {
	Target float64  `json:"target"`
	EAR    *float64 `json:"ear"`
	Type   string   `json:"type"`
}

type AdequacyAssessment struct {
	Verdict    string  `json:"verdict"`
	Pct        float64 `json:"pct"`
	PctLow     float64 `json:"pctLow"`
	PctHigh    float64 `json:"pctHigh"`
	Target     float64 `json:"target"`
	TargetLow  float64 `json:"targetLow"`
	TargetHigh float64 `json:"targetHigh"`
	Type       string  `json:"type"`
}

// ReferenceFor is nutrientReference: the value for one sex ("male" or "female"),
// scaled to the mean calories where the entry asks for it.
func ReferenceFor(entry RDAEntry, sex string, avgCalories *float64) NutrientReference {
	fixed, ear := entry.RDAFemale, entry.EARFemale
	if sex == "male" {
		fixed, ear = entry.RDAMale, entry.EARMale
	}
	if entry.Per1000Kcal != nil && avgCalories != nil && *avgCalories > 0 {
		fixed = float64(*entry.Per1000Kcal**avgCalories) / 1000
	}
	return NutrientReference{fixed, ear, entry.ReferenceType}
}

// VerdictFor is verdictFor.
func VerdictFor(intake float64, ref NutrientReference) string {
	switch ref.Type {
	case TypeCDRR:
		if intake <= ref.Target {
			return LikelyAdequate
		}
		return AboveLimit
	case TypeAI:
		if intake >= ref.Target {
			return LikelyAdequate
		}
		return NoConclusion
	}
	switch {
	case intake >= ref.Target:
		return LikelyAdequate
	case ref.EAR == nil || intake >= *ref.EAR:
		return Uncertain
	}
	return LikelyInadequate
}

// AssessAdequacy is assessAdequacy; sex is "" when nobody said.
func AssessAdequacy(entry RDAEntry, intake float64, sex string, avgCalories *float64) AdequacyAssessment {
	pctOf := func(target float64) float64 {
		if target > 0 {
			return float64(float64(intake/target) * 100)
		}
		return 0
	}
	if sex != "" {
		ref := ReferenceFor(entry, sex, avgCalories)
		pct := pctOf(ref.Target)
		return AdequacyAssessment{VerdictFor(intake, ref), pct, pct, pct, ref.Target, ref.Target, ref.Target, ref.Type}
	}
	male, female := ReferenceFor(entry, "male", avgCalories), ReferenceFor(entry, "female", avgCalories)
	verdict := VerdictFor(intake, male)
	if verdict != VerdictFor(intake, female) {
		verdict = DependsOnSex
	}
	low, high := min(male.Target, female.Target), max(male.Target, female.Target)
	strict := high
	if male.Type == TypeCDRR {
		strict = low
	}
	return AdequacyAssessment{verdict, pctOf(strict), pctOf(high), pctOf(low), strict, low, high, male.Type}
}
