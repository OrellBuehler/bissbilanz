package js

import "math"

// Math.exp, log, pow, sin, cos and atan2 are the C library's in the Bun of the
// production image, which is musl 1.2, and Go's own functions miss them in the
// last bit. These are musl's routines, compiled as for x86-64, without fused
// multiplication: every product that is added goes through float64 so that no
// compiler fuses it. exp, log and pow are Copyright (c) 2018, Arm Limited,
// SPDX-License-Identifier: MIT.

const (
	invLn2N   = 0x1.71547652b82fep0 * 128
	shift     = 0x1.8p52
	negLn2hiN = -0x1.62e42fefa0000p-8
	negLn2loN = -0x1.cf79abc9e3b3ap-47
	expC2     = 0x1.ffffffffffdbdp-2
	expC3     = 0x1.555555555543cp-3
	expC4     = 0x1.55555cf172b91p-5
	expC5     = 0x1.1111167a4d017p-7
	ln2hi     = 0x1.62e42fefa3800p-1
	ln2lo     = 0x1.ef35793c76730p-45
)

// Exp is Math.exp.
func Exp(x float64) float64 {
	switch top := top12(x) & 0x7ff; {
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
	return expTail(x, 0, 0)
}

func top12(x float64) uint64 { return math.Float64bits(x) >> 52 }

// expTail is exp(x+xtail), negated where sign is 1<<18, for x of a magnitude
// between 2^-54 and 1024.
func expTail(x, xtail float64, sign uint64) float64 {
	z := float64(invLn2N * x)
	kd := float64(z + shift)
	ki := math.Float64bits(kd)
	kd = float64(kd - shift)
	r := float64(float64(x+float64(kd*negLn2hiN)) + float64(kd*negLn2loN))
	r = float64(r + xtail)
	i := 2 * (ki % 128)
	sbits := expTable[i+1] + (ki+sign)<<45
	r2 := float64(r * r)
	tmp := float64(math.Float64frombits(expTable[i]) + r)
	tmp = float64(tmp + float64(r2*float64(expC2+float64(r*expC3))))
	tmp = float64(tmp + float64(float64(r2*r2)*float64(expC4+float64(r*expC5))))
	if top12(x)&0x7ff < 0x408 {
		scale := math.Float64frombits(sbits)
		return float64(scale + float64(scale*tmp))
	}
	// The result may overflow or be subnormal.
	if ki&0x80000000 == 0 {
		scale := math.Float64frombits(sbits - 1009<<52)
		return float64(0x1p1009 * float64(scale+float64(scale*tmp)))
	}
	sbits += 1022 << 52
	scale := math.Float64frombits(sbits)
	y := float64(scale + float64(scale*tmp))
	if math.Abs(y) < 1 {
		one := 1.0
		if y < 0 {
			one = -1
		}
		lo := float64(float64(scale-y) + float64(scale*tmp))
		hi := float64(one + y)
		lo = float64(float64(float64(one-hi)+y) + lo)
		y = float64(float64(hi+lo) - one)
		if y == 0 {
			y = math.Float64frombits(sbits & (1 << 63))
		}
	}
	return float64(0x1p-1022 * y)
}

// Log is Math.log.
func Log(x float64) float64 {
	const (
		a0  = -0x1.0000000000001p-1
		a1  = 0x1.555555551305bp-2
		a2  = -0x1.fffffffeb4590p-3
		a3  = 0x1.999b324f10111p-3
		a4  = -0x1.55575e506c89fp-3
		b0  = -0x1p-1
		b1  = 0x1.5555555555577p-2
		b2  = -0x1.ffffffffffdcbp-3
		b3  = 0x1.999999995dd0cp-3
		b4  = -0x1.55555556745a7p-3
		b5  = 0x1.24924a344de30p-3
		b6  = -0x1.fffffa4423d65p-4
		b7  = 0x1.c7184282ad6cap-4
		b8  = -0x1.999eb43b068ffp-4
		b9  = 0x1.78182f7afd085p-4
		b10 = -0x1.5521375d145cdp-4
	)
	ix := math.Float64bits(x)
	if ix-0x3fee000000000000 < 0x3090000000000 {
		if x == 1 {
			return 0
		}
		r := float64(x - 1)
		r2 := float64(r * r)
		r3 := float64(r * r2)
		p3 := float64(float64(float64(b7+float64(r*b8))+float64(r2*b9)) + float64(r3*b10))
		p2 := float64(float64(float64(b4+float64(r*b5))+float64(r2*b6)) + float64(r3*p3))
		p1 := float64(float64(float64(b1+float64(r*b2))+float64(r2*b3)) + float64(r3*p2))
		y := float64(r3 * p1)
		w := float64(r * 0x1p27)
		rhi := float64(float64(r+w) - w)
		rlo := float64(r - rhi)
		w = float64(float64(rhi*rhi) * b0)
		hi := float64(r + w)
		lo := float64(float64(r-hi) + w)
		lo = float64(lo + float64(float64(b0*rlo)*float64(rhi+r)))
		return float64(float64(y+lo) + hi)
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
	i := tmp >> 45 % 128
	k := float64(int64(tmp) >> 52)
	z := math.Float64frombits(ix - tmp&(0xfff<<52))
	invc, logc := logTable[i][0], logTable[i][1]
	r := float64(float64(float64(z-logCentre[i][0])-logCentre[i][1]) * invc)
	w := float64(float64(k*ln2hi) + logc)
	hi := float64(w + r)
	lo := float64(float64(float64(w-hi)+r) + float64(k*ln2lo))
	r2 := float64(r * r)
	q := float64(float64(a1+float64(r*a2)) + float64(r2*float64(a3+float64(r*a4))))
	y := float64(lo + float64(r2*a0))
	y = float64(y + float64(float64(r*r2)*q))
	return float64(y + hi)
}

// Pow is Math.pow. The engine multiplies out a whole exponent from 0 to 1000 and
// takes the root for 0.5 and -0.5 itself, and has the library do the rest.
func Pow(x, y float64) float64 {
	if math.IsNaN(y) || math.IsInf(y, 0) && math.Abs(x) == 1 {
		return math.NaN()
	}
	if x != 0 && !math.IsInf(x, 0) {
		switch y {
		case 0.5:
			return math.Sqrt(x)
		case -0.5:
			return 1 / math.Sqrt(x)
		}
	}
	if y >= 0 && y <= 1000 && y == math.Trunc(y) {
		result := 1.0
		for n := int(y); n != 0; n >>= 1 {
			if n&1 != 0 {
				result = float64(result * x)
			}
			x = float64(x * x)
		}
		return result
	}
	return cpow(x, y)
}

// checkInt is 0 for a number with a fraction, 1 for an odd one, 2 for an even one.
func checkInt(iy uint64) int {
	e := iy >> 52 & 0x7ff
	switch {
	case e < 0x3ff:
		return 0
	case e > 0x3ff+52:
		return 2
	case iy&(1<<(0x3ff+52-e)-1) != 0:
		return 0
	case iy&(1<<(0x3ff+52-e)) != 0:
		return 1
	}
	return 2
}

func zeroInfNaN(i uint64) bool { return 2*i-1 >= 2*0x7ff0000000000000-1 }

// cpow is musl's pow.
func cpow(x, y float64) float64 {
	const one, inf = 0x3ff0000000000000, 0x7ff0000000000000
	var sign uint64
	ix, iy := math.Float64bits(x), math.Float64bits(y)
	topx, topy := top12(x), top12(y)
	if topx-1 >= 0x7ff-1 || topy&0x7ff-0x3be >= 0x43e-0x3be {
		if zeroInfNaN(iy) {
			switch {
			case 2*iy == 0 || ix == one:
				return 1
			case 2*ix > 2*inf || 2*iy > 2*inf:
				return x + y
			case 2*ix == 2*one:
				return 1
			case (2*ix < 2*one) == (iy>>63 == 0):
				return 0
			}
			return float64(y * y)
		}
		if zeroInfNaN(ix) {
			x2 := float64(x * x)
			if ix>>63 != 0 && checkInt(iy) == 1 {
				x2 = -x2
			}
			if iy>>63 != 0 {
				return 1 / x2
			}
			return x2
		}
		if ix>>63 != 0 {
			yint := checkInt(iy)
			if yint == 0 {
				return math.NaN()
			}
			if yint == 1 {
				sign = 0x800 << 7
			}
			ix &= 1<<63 - 1
			topx &= 0x7ff
		}
		if topy&0x7ff-0x3be >= 0x43e-0x3be {
			switch {
			case ix == one:
				return 1
			case topy&0x7ff < 0x3be:
				if ix > one {
					return 1 + y
				}
				return 1 - y
			case (ix > one) == (topy < 0x800):
				return math.Inf(1)
			}
			return 0
		}
		if topx == 0 {
			ix = math.Float64bits(float64(x*0x1p52)) & (1<<63 - 1)
			ix -= 52 << 52
		}
	}
	hi, lo := powLog(ix)
	yhi := math.Float64frombits(iy & ^uint64(1<<27-1))
	ylo := float64(y - yhi)
	lhi := math.Float64frombits(math.Float64bits(hi) & ^uint64(1<<27-1))
	llo := float64(float64(hi-lhi) + lo)
	ehi := float64(yhi * lhi)
	elo := float64(float64(ylo*lhi) + float64(y*llo))
	switch top := top12(ehi) & 0x7ff; {
	case top < 0x3c9:
		if sign != 0 {
			return -float64(1 + ehi)
		}
		return float64(1 + ehi)
	case top >= 0x409:
		z := math.Inf(1)
		if ehi < 0 {
			z = 0
		}
		if sign != 0 {
			return -z
		}
		return z
	}
	return expTail(ehi, elo, sign)
}

// powLog is the logarithm of pow, as a sum of two floats.
func powLog(ix uint64) (y, tail float64) {
	const (
		a0 = -0x1p-1
		a1 = 0x1.555555555556p-2 * -2
		a2 = -0x1.0000000000006p-2 * -2
		a3 = 0x1.999999959554ep-3 * 4
		a4 = -0x1.555555529a47ap-3 * 4
		a5 = 0x1.2495b9b4845e9p-3 * -8
		a6 = -0x1.0002b8b263fc3p-3 * -8
	)
	tmp := ix - 0x3fe6955500000000
	i := tmp >> 45 % 128
	kd := float64(int64(tmp) >> 52)
	iz := ix - tmp&(0xfff<<52)
	z := math.Float64frombits(iz)
	invc, logc, logctail := powTable[i][0], powTable[i][1], powTable[i][2]
	zhi := math.Float64frombits((iz + 1<<31) & ^uint64(1<<32-1))
	zlo := float64(z - zhi)
	rhi := float64(float64(zhi*invc) - 1)
	rlo := float64(zlo * invc)
	r := float64(rhi + rlo)

	t1 := float64(float64(kd*ln2hi) + logc)
	t2 := float64(t1 + r)
	lo1 := float64(float64(kd*ln2lo) + logctail)
	lo2 := float64(float64(t1-t2) + r)

	ar := float64(a0 * r)
	ar2 := float64(r * ar)
	ar3 := float64(r * ar2)
	arhi := float64(a0 * rhi)
	arhi2 := float64(rhi * arhi)
	hi := float64(t2 + arhi2)
	lo3 := float64(rlo * float64(ar+arhi))
	lo4 := float64(float64(t2-hi) + arhi2)

	p := float64(a5 + float64(r*a6))
	p = float64(float64(a3+float64(r*a4)) + float64(ar2*p))
	p = float64(float64(a1+float64(r*a2)) + float64(ar2*p))
	p = float64(ar3 * p)
	lo := float64(float64(float64(float64(lo1+lo2)+lo3)+lo4) + p)
	y = float64(hi + lo)
	return y, float64(float64(hi-y) + lo)
}
