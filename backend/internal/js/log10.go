package js

import "math"

// Log10 is Math.log10 as musl computes it, the libm of the production image; Go's
// own math.Log10 differs in the last bit.
func Log10(x float64) float64 {
	const (
		ivln10hi = 4.34294481878168880939e-01
		ivln10lo = 2.50829467116452752298e-11
		log2hi   = 3.01029995663611771306e-01
		log2lo   = 3.69423907715893207200e-13
		lg1      = 6.666666666666735130e-01
		lg2      = 3.999999999940941908e-01
		lg3      = 2.857142874366239149e-01
		lg4      = 2.222219843214978396e-01
		lg5      = 1.818357216161805012e-01
		lg6      = 1.531383769920937332e-01
		lg7      = 1.479819860511658591e-01
	)
	switch {
	case x != x || x > math.MaxFloat64:
		return x
	case x == 0:
		return math.Inf(-1)
	case x < 0:
		return math.NaN()
	case x == 1:
		return 0
	}
	bits := math.Float64bits(x)
	k := 0
	if bits < 0x0010000000000000 {
		k = -54
		bits = math.Float64bits(x * 0x1p54)
	}
	high := uint32(bits>>32) + 0x3ff00000 - 0x3fe6a09e
	k += int(high>>20) - 0x3ff
	high = high&0x000fffff + 0x3fe6a09e
	x = math.Float64frombits(uint64(high)<<32 | bits&0xffffffff)

	f := x - 1
	hfsq := float64(0.5 * f * f)
	s := f / (2 + f)
	z := float64(s * s)
	w := float64(z * z)
	t1 := float64(w * (lg2 + float64(w*(lg4+float64(w*lg6)))))
	t2 := float64(z * (lg1 + float64(w*(lg3+float64(w*(lg5+float64(w*lg7)))))))
	r := t2 + t1

	hi := math.Float64frombits(math.Float64bits(f-hfsq) &^ 0xffffffff)
	lo := f - hi - hfsq + float64(s*(hfsq+r))
	valHi := float64(hi * ivln10hi)
	dk := float64(k)
	y := float64(dk * log2hi)
	valLo := float64(dk*log2lo) + float64((lo+hi)*ivln10lo) + float64(lo*ivln10hi)
	sum := y + valHi
	valLo += (y - sum) + valHi
	return valLo + sum
}
