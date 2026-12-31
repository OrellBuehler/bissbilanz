package analytics

const (
	NiacinKey              = "vitaminB3"
	NiacinEquivalentsBasis = "niacin_equivalents"
)

const proteinGPerNiacinMg = 6

// NiacinEquivalents is niacinEquivalents: nil stays nil.
func NiacinEquivalents(niacinMg *float64, proteinG float64) *float64 {
	if niacinMg == nil {
		return nil
	}
	return number(*niacinMg + float64(proteinG/proteinGPerNiacinMg))
}

// ReferenceIntake is referenceIntake: the amount compared with a reference value.
func ReferenceIntake(nutrientKey string, amount *float64, proteinG float64) *float64 {
	if nutrientKey == NiacinKey {
		return NiacinEquivalents(amount, proteinG)
	}
	return amount
}
