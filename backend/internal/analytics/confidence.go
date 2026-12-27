package analytics

const (
	Insufficient = "insufficient"
	Low          = "low"
	Medium       = "medium"
	High         = "high"
)

// Confidence is getConfidenceLevel.
func Confidence(sampleSize int) string {
	switch {
	case sampleSize < 7:
		return Insufficient
	case sampleSize < 14:
		return Low
	case sampleSize < 30:
		return Medium
	}
	return High
}

func total[T any](items []T, value func(T) float64) float64 {
	sum := 0.0
	for _, item := range items {
		sum += value(item)
	}
	return sum
}

func mean(values []float64) float64 {
	return total(values, func(v float64) float64 { return v }) / float64(len(values))
}

// deviation is the mean or sample variance: the squared distances from m over n.
func deviation(values []float64, m, n float64) float64 {
	return total(values, func(v float64) float64 {
		d := float64(v - m)
		return float64(d * d)
	}) / n
}
