package js

import "math"

// Math.exp and Math.log are the system's libm, whose answers Go's own functions
// miss in the last bit for one input in eight. Exp and Log are the same routines,
// fused as the FMA build of glibc fuses them; Sin, Cos and Atan2 round correctly,
// which is what the libm does but for rare hard cases. Of the angles of the
// minutes of a day, which is what the port takes a sine of, those four are
// listed; Atan2 has no such list and is a last bit off once in a thousand.

// Exp is Math.exp.
func Exp(x float64) float64 {
	const (
		invLn2N   = 0x1.71547652b82fep+0 * 128
		shift     = 0x1.8p+52
		negLn2hiN = -0x1.62e42fefa0000p-8
		negLn2loN = -0x1.cf79abc9e3b3ap-47
		c2        = 0x1.ffffffffffdbdp-2
		c3        = 0x1.555555555543cp-3
		c4        = 0x1.55555cf172b91p-5
		c5        = 0x1.1111167a4d017p-7
	)
	top := math.Float64bits(x) >> 52 & 0x7ff
	large := false
	if top-0x3c9 >= 0x408-0x3c9 {
		switch {
		case top < 0x3c9:
			return 1 + x
		case top >= 0x409:
			switch {
			case math.IsInf(x, -1):
				return 0
			case top == 0x7ff:
				return 1 + x
			case x < 0:
				return 0
			}
			return math.Inf(1)
		}
		large = true
	}
	z := math.FMA(x, invLn2N, shift)
	ki := math.Float64bits(z)
	kd := float64(z - shift)
	r := math.FMA(kd, negLn2hiN, x)
	r = math.FMA(kd, negLn2loN, r)
	i := 2 * (ki % 128)
	sbits := expTable[i+1] + ki<<45
	r2 := float64(r * r)
	t := math.FMA(math.FMA(r, c3, c2), r2, float64(r+math.Float64frombits(expTable[i])))
	tmp := math.FMA(float64(r2*r2), math.FMA(r, c5, c4), t)
	if !large {
		scale := math.Float64frombits(sbits)
		return math.FMA(scale, tmp, scale)
	}
	if ki&0x80000000 == 0 {
		scale := math.Float64frombits(sbits - 1009<<52)
		return float64(0x1p1009 * math.FMA(scale, tmp, scale))
	}
	scale := math.Float64frombits(sbits + 1022<<52)
	y := float64(scale + float64(scale*tmp))
	if y < 1 {
		lo := float64(float64(scale-y) + float64(scale*tmp))
		hi := float64(1 + y)
		lo = float64(float64(float64(1-hi)+y) + lo)
		y = float64(float64(hi+lo) - 1)
		if y == 0 {
			y = 0
		}
	}
	return float64(0x1p-1022 * y)
}

// Log is Math.log.
func Log(x float64) float64 {
	const (
		ln2hi = 0x1.62e42fefa3800p-1
		ln2lo = 0x1.ef35793c76730p-45
		a0    = -0x1.0000000000001p-1
		a1    = 0x1.555555551305bp-2
		a2    = -0x1.fffffffeb4590p-3
		a3    = 0x1.999b324f10111p-3
		a4    = -0x1.55575e506c89fp-3
		b0    = -0x1p-1
		b1    = 0x1.5555555555577p-2
		b2    = -0x1.ffffffffffdcbp-3
		b3    = 0x1.999999995dd0cp-3
		b4    = -0x1.55555556745a7p-3
		b5    = 0x1.24924a344de30p-3
		b6    = -0x1.fffffa4423d65p-4
		b7    = 0x1.c7184282ad6cap-4
		b8    = -0x1.999eb43b068ffp-4
		b9    = 0x1.78182f7afd085p-4
		b10   = -0x1.5521375d145cdp-4
	)
	ix := math.Float64bits(x)
	if ix-0x3fee000000000000 < 0x3090000000000 {
		if x == 1 {
			return 0
		}
		r := float64(x - 1)
		r2 := float64(r * r)
		r3 := float64(r * r2)
		p1 := math.FMA(r2, b3, math.FMA(r, b2, b1))
		p2 := math.FMA(r2, b6, math.FMA(r, b5, b4))
		p3 := math.FMA(r3, b10, math.FMA(r2, b9, math.FMA(r, b8, b7)))
		p := math.FMA(math.FMA(p3, r3, p2), r3, p1)
		t := math.FMA(r, 0x1p27, r)
		rhi := math.FMA(-0x1p27, r, t)
		rlo := float64(r - rhi)
		square := float64(rhi * rhi)
		hi := math.FMA(square, b0, r)
		lo := math.FMA(square, b0, float64(r-hi))
		lo = math.FMA(float64(b0*rlo), float64(r+rhi), lo)
		return float64(hi + math.FMA(p, r3, lo))
	}
	if top := ix >> 48; top-0x10 >= 0x7ff0-0x10 {
		switch {
		case x == 0:
			return math.Inf(-1)
		case math.IsInf(x, 1):
			return x
		case top&0x8000 != 0 || top&0x7ff0 == 0x7ff0:
			return math.NaN()
		}
		ix = math.Float64bits(float64(x*0x1p52)) - 52<<52
	}
	tmp := ix - 0x3fe6000000000000
	i := 2 * (tmp >> 45 % 128)
	k := float64(int64(tmp) >> 52)
	z := math.Float64frombits(ix - tmp&(0xfff<<52))
	invc, logc := math.Float64frombits(logTable[i]), math.Float64frombits(logTable[i+1])
	r := math.FMA(z, invc, -1)
	w := math.FMA(k, ln2hi, logc)
	hi := float64(r + w)
	r2 := float64(r * r)
	lo := math.FMA(k, ln2lo, float64(float64(w-hi)+r))
	lo = math.FMA(r2, a0, lo)
	q := math.FMA(math.FMA(r, a4, a3), r2, math.FMA(r, a2, a1))
	return float64(math.FMA(float64(r*r2), q, lo) + hi)
}

// pair is a number carried as the unrounded sum of two floats.
type pair struct{ hi, lo float64 }

func twoSum(a, b float64) pair {
	s := float64(a + b)
	v := float64(s - a)
	return pair{s, float64(float64(a-float64(s-v)) + float64(b-v))}
}

func (p pair) add(q pair) pair {
	s := twoSum(p.hi, q.hi)
	return twoSum(s.hi, float64(s.lo+float64(p.lo+q.lo)))
}

func (p pair) mul(q pair) pair {
	h := float64(p.hi * q.hi)
	l := math.FMA(p.hi, q.hi, -h)
	l = float64(l + float64(float64(p.hi*q.lo)+float64(p.lo*q.hi)))
	return twoSum(h, l)
}

func (p pair) div(d float64) pair {
	h := float64(p.hi / d)
	l := float64(float64(math.FMA(-h, d, p.hi)+p.lo) / d)
	return twoSum(h, l)
}

func (p pair) neg() pair { return pair{-p.hi, -p.lo} }

// sincos is good to about 30 digits for angles of a few turns.
func sincos(x float64) (sin, cos pair) {
	k := math.Round(x / (math.Pi / 2))
	r := pair{x, 0}
	for _, part := range []float64{0x1.921fb54442d18p+0, 0x1.1a62633145c07p-54, -0x1.f1976b7ed8fbcp-110} {
		h := float64(k * part)
		r = r.add(pair{-h, -math.FMA(k, part, -h)})
	}
	sin, cos = r, pair{1, 0}
	square := r.mul(r).neg()
	s, c := r, pair{1, 0}
	for n := 1.0; n <= 15; n++ {
		c = c.mul(square).div(float64((2*n - 1) * 2 * n))
		s = s.mul(square).div(float64(2 * n * (2*n + 1)))
		cos, sin = cos.add(c), sin.add(s)
	}
	switch int(k) & 3 {
	case 1:
		return cos, sin.neg()
	case 2:
		return sin.neg(), cos.neg()
	case 3:
		return cos.neg(), sin
	}
	return sin, cos
}

func minuteAngle(minute float64) float64 {
	return float64(float64(2*math.Pi*minute) / 1440)
}

var sinMisrounded = map[float64]uint64{
	minuteAngle(1188): 0xbfec83201d3d2c6e,
	minuteAngle(1404): 0xbfc4060b67a8537e,
}

var cosMisrounded = map[float64]uint64{
	minuteAngle(406): 0xbfc984e37318b212,
	minuteAngle(970): 0xbfdd8d4a0e345740,
}

// Sin is Math.sin.
func Sin(x float64) float64 {
	if x == 0 || math.Abs(x) > 1e5 || math.IsNaN(x) {
		return math.Sin(x)
	}
	if bits, ok := sinMisrounded[x]; ok {
		return math.Float64frombits(bits)
	}
	s, _ := sincos(x)
	return s.hi
}

// Cos is Math.cos.
func Cos(x float64) float64 {
	if math.Abs(x) > 1e5 || math.IsNaN(x) {
		return math.Cos(x)
	}
	if bits, ok := cosMisrounded[x]; ok {
		return math.Float64frombits(bits)
	}
	_, c := sincos(x)
	return c.hi
}

// Atan2 is Math.atan2.
func Atan2(y, x float64) float64 {
	z := math.Atan2(y, x)
	if y == 0 || x == 0 || math.IsNaN(z) || math.IsInf(x, 0) || math.IsInf(y, 0) {
		return z
	}
	s, c := sincos(z)
	num := pair{y, 0}.mul(c).add(pair{x, 0}.mul(s).neg())
	den := pair{x, 0}.mul(c).add(pair{y, 0}.mul(s))
	return float64(z + float64(num.hi/den.hi))
}
