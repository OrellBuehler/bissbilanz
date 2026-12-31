package js

import "math"

// sin, cos, atan and atan2 as musl 1.2 has them, from FreeBSD's msun:
//
// Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
// Developed at SunSoft, a Sun Microsystems, Inc. business.
// Permission to use, copy, modify, and distribute this software is freely
// granted, provided that this notice is preserved.

func highWord(x float64) uint32 { return uint32(math.Float64bits(x) >> 32) }

// kernelSin is __sin: sin(x+y) for |x| up to pi/4, y the tail of x.
func kernelSin(x, y float64, tail bool) float64 {
	const (
		s1 = -1.66666666666666324348e-01
		s2 = 8.33333333332248946124e-03
		s3 = -1.98412698298579493134e-04
		s4 = 2.75573137070700676789e-06
		s5 = -2.50507602534068634195e-08
		s6 = 1.58969099521155010221e-10
	)
	z := float64(x * x)
	w := float64(z * z)
	r := float64(s2 + float64(z*float64(s3+float64(z*s4))))
	r = float64(r + float64(float64(z*w)*float64(s5+float64(z*s6))))
	v := float64(z * x)
	if !tail {
		return float64(x + float64(v*float64(s1+float64(z*r))))
	}
	a := float64(z * float64(float64(0.5*y)-float64(v*r)))
	return float64(x - float64(float64(a-y)-float64(v*s1)))
}

// kernelCos is __cos.
func kernelCos(x, y float64) float64 {
	const (
		c1 = 4.16666666666666019037e-02
		c2 = -1.38888888888741095749e-03
		c3 = 2.48015872894767294178e-05
		c4 = -2.75573143513906633035e-07
		c5 = 2.08757232129817482790e-09
		c6 = -1.13596475577881948265e-11
	)
	z := float64(x * x)
	w := float64(z * z)
	r := float64(z * float64(c1+float64(z*float64(c2+float64(z*c3)))))
	r = float64(r + float64(float64(w*w)*float64(c4+float64(z*float64(c5+float64(z*c6))))))
	hz := float64(0.5 * z)
	w = float64(1 - hz)
	return float64(w + float64(float64(float64(1-w)-hz)+float64(float64(z*r)-float64(x*y))))
}

// remPio2 is __rem_pio2: x less n quarter turns, as a sum of two floats.
func remPio2(x float64) (n int, y0, y1 float64) {
	const (
		toint   = 1.5 / 0x1p-52
		pio4    = 0x1.921fb54442d18p-1
		invpio2 = 6.36619772367581382433e-01
		pio2_1  = 1.57079632673412561417e+00
		pio2_1t = 6.07710050650619224932e-11
		pio2_2  = 6.07710050630396597660e-11
		pio2_2t = 2.02226624879595063154e-21
		pio2_3  = 2.02226624871116645580e-21
		pio2_3t = 8.47842766036889956997e-32
	)
	negative := math.Signbit(x)
	ix := highWord(x) & 0x7fffffff
	// Up to 9pi/4, away from the multiples of pi/2, k quarter turns go at once.
	near := func(k int) (int, float64, float64) {
		hi, lo := float64(float64(k)*pio2_1), float64(float64(k)*pio2_1t)
		if negative {
			hi, lo, k = -hi, -lo, -k
		}
		z := float64(x - hi)
		y0 := float64(z - lo)
		return k, y0, float64(float64(z-y0) - lo)
	}
	switch {
	case ix <= 0x400f6a7a:
		if ix&0xfffff != 0x921fb {
			if ix <= 0x4002d97c {
				return near(1)
			}
			return near(2)
		}
	case ix <= 0x401c463b:
		if ix <= 0x4015fdbc {
			if ix != 0x4012d97c {
				return near(3)
			}
		} else if ix != 0x401921fb {
			return near(4)
		}
	case ix >= 0x413921fb:
		if ix >= 0x7ff00000 {
			return 0, x - x, x - x
		}
		return remPio2Large(x)
	}
	fn := float64(float64(float64(x*invpio2)+toint) - toint)
	n = int(int32(fn))
	r := float64(x - float64(fn*pio2_1))
	w := float64(fn * pio2_1t)
	if float64(r-w) < -pio4 {
		n--
		fn--
		r = float64(x - float64(fn*pio2_1))
		w = float64(fn * pio2_1t)
	} else if float64(r-w) > pio4 {
		n++
		fn++
		r = float64(x - float64(fn*pio2_1))
		w = float64(fn * pio2_1t)
	}
	y0 = float64(r - w)
	exponent := func(v float64) int { return int(math.Float64bits(v) >> 52 & 0x7ff) }
	if ex := int(ix >> 20); ex-exponent(y0) > 16 {
		t := r
		w = float64(fn * pio2_2)
		r = float64(t - w)
		w = float64(float64(fn*pio2_2t) - float64(float64(t-r)-w))
		y0 = float64(r - w)
		if ex-exponent(y0) > 49 {
			t = r
			w = float64(fn * pio2_3)
			r = float64(t - w)
			w = float64(float64(fn*pio2_3t) - float64(float64(t-r)-w))
			y0 = float64(r - w)
		}
	}
	return n, y0, float64(float64(r-y0) - w)
}

// The bits of 2/pi, 24 at a time, far enough for the largest float.
var twoOverPi = [...]int32{
	0xA2F983, 0x6E4E44, 0x1529FC, 0x2757D1, 0xF534DD, 0xC0DB62, 0x95993C, 0x439041,
	0xFE5163, 0xABDEBB, 0xC561B7, 0x246E3A, 0x424DD2, 0xE00649, 0x2EEA09, 0xD1921C,
	0xFE1DEB, 0x1CB129, 0xA73EE8, 0x8235F5, 0x2EBB44, 0x84E99C, 0x7026B4, 0x5F7E41,
	0x3991D6, 0x398353, 0x39F49C, 0x845F8B, 0xBDF928, 0x3B1FF8, 0x97FFDE, 0x05980F,
	0xEF2F11, 0x8B5A0A, 0x6D1F6D, 0x367ECF, 0x27CB09, 0xB74F46, 0x3F669E, 0x5FEA2D,
	0x7527BA, 0xC7EBE5, 0xF17B3D, 0x0739F7, 0x8A5292, 0xEA6BFB, 0x5FB11F, 0x8D5D08,
	0x560330, 0x46FC7B, 0x6BABF0, 0xCFBC20, 0x9AF436, 0x1DA9E3, 0x91615E, 0xE61B08,
	0x659985, 0x5F14A0, 0x68408D, 0xFFD880, 0x4D7327, 0x310606, 0x1556CA, 0x73A8C9,
	0x60E27B, 0xC08C6B,
}

var pio2Parts = [...]float64{
	1.57079625129699707031e+00,
	7.54978941586159635335e-08,
	5.39030252995776476554e-15,
	3.28200341580791294123e-22,
	1.27065575308067607349e-29,
	1.22933308981111328932e-36,
	2.73370053816464559624e-44,
	2.16741683877804819444e-51,
}

// remPio2Large is __rem_pio2 for |x| from 2^20 quarter turns on, with
// __rem_pio2_large at double precision.
func remPio2Large(x float64) (int, float64, float64) {
	ix := int(highWord(x) & 0x7fffffff)
	z := math.Float64frombits(math.Float64bits(x)&(1<<52-1) | (0x3ff+23)<<52)
	var tx [3]float64
	for i := range 2 {
		tx[i] = float64(int32(z))
		z = float64(float64(z-tx[i]) * 0x1p24)
	}
	tx[2] = z
	last := 2
	for tx[last] == 0 {
		last--
	}
	n, y0, y1 := remPio2Parts(tx[:last+1], ix>>20-(0x3ff+23))
	if math.Signbit(x) {
		return -n, -y0, -y1
	}
	return n, y0, y1
}

// remPio2Parts is __rem_pio2_large for |x| as 24-bit pieces times 2^e0.
func remPio2Parts(x []float64, e0 int) (int, float64, float64) {
	const jk = 4
	var iq [20]int32
	var f, q, fq [20]float64
	jx := len(x) - 1
	jv := max((e0-3)/24, 0)
	q0 := e0 - 24*(jv+1)
	for i, j := 0, jv-jx; i <= jx+jk; i, j = i+1, j+1 {
		if j >= 0 {
			f[i] = float64(twoOverPi[j])
		}
	}
	product := func(i int) float64 {
		fw := 0.0
		for j := 0; j <= jx; j++ {
			fw = float64(fw + float64(x[j]*f[jx+i-j]))
		}
		return fw
	}
	for i := 0; i <= jk; i++ {
		q[i] = product(i)
	}
	jz := jk
	var n, ih int32
	var z float64
	for {
		z = q[jz]
		for i, j := 0, jz; j > 0; i, j = i+1, j-1 {
			fw := float64(int32(float64(0x1p-24 * z)))
			iq[i] = int32(float64(z - float64(0x1p24*fw)))
			z = float64(q[j-1] + fw)
		}
		z = math.Ldexp(z, q0)
		z = float64(z - float64(8*math.Floor(float64(z*0.125))))
		n = int32(z)
		z = float64(z - float64(n))
		ih = 0
		switch {
		case q0 > 0:
			i := iq[jz-1] >> (24 - q0)
			n += i
			iq[jz-1] -= i << (24 - q0)
			ih = iq[jz-1] >> (23 - q0)
		case q0 == 0:
			ih = iq[jz-1] >> 23
		case z >= 0.5:
			ih = 2
		}
		if ih > 0 {
			n++
			carry := false
			for i := range jz {
				j := iq[i]
				if carry {
					iq[i] = 0xffffff - j
				} else if j != 0 {
					carry = true
					iq[i] = 0x1000000 - j
				}
			}
			switch q0 {
			case 1:
				iq[jz-1] &= 0x7fffff
			case 2:
				iq[jz-1] &= 0x3fffff
			}
			if ih == 2 {
				z = float64(1 - z)
				if carry {
					z = float64(z - math.Ldexp(1, q0))
				}
			}
		}
		if z != 0 {
			break
		}
		j := int32(0)
		for i := jz - 1; i >= jk; i-- {
			j |= iq[i]
		}
		if j != 0 {
			break
		}
		// Every bit cancelled: more terms are needed.
		k := 1
		for iq[jk-k] == 0 {
			k++
		}
		for i := jz + 1; i <= jz+k; i++ {
			f[jx+i] = float64(twoOverPi[jv+i])
			q[i] = product(i)
		}
		jz += k
	}
	if z == 0 {
		jz--
		q0 -= 24
		for iq[jz] == 0 {
			jz--
			q0 -= 24
		}
	} else {
		z = math.Ldexp(z, -q0)
		if z >= 0x1p24 {
			fw := float64(int32(float64(0x1p-24 * z)))
			iq[jz] = int32(float64(z - float64(0x1p24*fw)))
			jz++
			q0 += 24
			iq[jz] = int32(fw)
		} else {
			iq[jz] = int32(z)
		}
	}
	scale := math.Ldexp(1, q0)
	for i := jz; i >= 0; i-- {
		q[i] = float64(scale * float64(iq[i]))
		scale = float64(scale * 0x1p-24)
	}
	for i := jz; i >= 0; i-- {
		fw := 0.0
		for k := 0; k <= jk && k <= jz-i; k++ {
			fw = float64(fw + float64(pio2Parts[k]*q[i+k]))
		}
		fq[jz-i] = fw
	}
	fw := 0.0
	for i := jz; i >= 0; i-- {
		fw = float64(fw + fq[i])
	}
	rest := float64(fq[0] - fw)
	for i := 1; i <= jz; i++ {
		rest = float64(rest + fq[i])
	}
	if ih != 0 {
		fw, rest = -fw, -rest
	}
	return int(n & 7), fw, rest
}

// Sin is Math.sin.
func Sin(x float64) float64 {
	ix := highWord(x) & 0x7fffffff
	switch {
	case ix <= 0x3fe921fb:
		if ix < 0x3e500000 {
			return x
		}
		return kernelSin(x, 0, false)
	case ix >= 0x7ff00000:
		return math.NaN()
	}
	n, y0, y1 := remPio2(x)
	switch n & 3 {
	case 0:
		return kernelSin(y0, y1, true)
	case 1:
		return kernelCos(y0, y1)
	case 2:
		return -kernelSin(y0, y1, true)
	}
	return -kernelCos(y0, y1)
}

// Cos is Math.cos.
func Cos(x float64) float64 {
	ix := highWord(x) & 0x7fffffff
	switch {
	case ix <= 0x3fe921fb:
		if ix < 0x3e46a09e {
			return 1
		}
		return kernelCos(x, 0)
	case ix >= 0x7ff00000:
		return math.NaN()
	}
	n, y0, y1 := remPio2(x)
	switch n & 3 {
	case 0:
		return kernelCos(y0, y1)
	case 1:
		return -kernelSin(y0, y1, true)
	case 2:
		return -kernelCos(y0, y1)
	}
	return kernelSin(y0, y1, true)
}

var (
	atanHi = [...]float64{4.63647609000806093515e-01, 7.85398163397448278999e-01, 9.82793723247329054082e-01, 1.57079632679489655800e+00}
	atanLo = [...]float64{2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17}
	atanT  = [...]float64{
		3.33333333333329318027e-01, -1.99999999998764832476e-01, 1.42857142725034663711e-01, -1.11111104054623557880e-01,
		9.09088713343650656196e-02, -7.69187620504482999495e-02, 6.66107313738753120669e-02, -5.83357013379057348645e-02,
		4.97687799461593236017e-02, -3.65315727442169155270e-02, 1.62858201153657823623e-02,
	}
)

func atan(x float64) float64 {
	ix := highWord(x)
	negative := ix>>31 != 0
	ix &= 0x7fffffff
	signed := func(z float64) float64 {
		if negative {
			return -z
		}
		return z
	}
	if ix >= 0x44100000 {
		if math.IsNaN(x) {
			return x
		}
		return signed(atanHi[3])
	}
	id := -1
	switch {
	case ix < 0x3fdc0000:
		if ix < 0x3e400000 {
			return x
		}
	default:
		x = math.Abs(x)
		switch {
		case ix < 0x3fe60000:
			id, x = 0, float64(float64(2*x)-1)/float64(2+x)
		case ix < 0x3ff30000:
			id, x = 1, float64(x-1)/float64(x+1)
		case ix < 0x40038000:
			id, x = 2, float64(x-1.5)/float64(1+float64(1.5*x))
		default:
			id, x = 3, -1/x
		}
	}
	z := float64(x * x)
	w := float64(z * z)
	poly := func(i int) float64 {
		p := atanT[i]
		for i -= 2; i >= 0; i -= 2 {
			p = float64(atanT[i] + float64(w*p))
		}
		return p
	}
	s1 := float64(z * poly(10))
	s2 := float64(w * poly(9))
	if id < 0 {
		return float64(x - float64(x*float64(s1+s2)))
	}
	z = float64(atanHi[id] - float64(float64(float64(x*float64(s1+s2))-atanLo[id])-x))
	return signed(z)
}

// Atan2 is Math.atan2.
func Atan2(y, x float64) float64 {
	const (
		pi   = 3.1415926535897931160e+00
		piLo = 1.2246467991473531772e-16
	)
	if math.IsNaN(x) || math.IsNaN(y) {
		return x + y
	}
	if x == 1 {
		return atan(y)
	}
	negY, negX := math.Signbit(y), math.Signbit(x)
	signed := func(z float64) float64 {
		if negY {
			return -z
		}
		return z
	}
	ix, iy := highWord(x)&0x7fffffff, highWord(y)&0x7fffffff
	switch {
	case y == 0:
		if negX {
			return signed(pi)
		}
		return y
	case x == 0:
		return signed(pi / 2)
	case math.IsInf(x, 0):
		switch {
		case math.IsInf(y, 0) && negX:
			return signed(3 * pi / 4)
		case math.IsInf(y, 0):
			return signed(pi / 4)
		case negX:
			return signed(pi)
		}
		return signed(0)
	case ix+64<<20 < iy || math.IsInf(y, 0):
		return signed(pi / 2)
	}
	z := 0.0
	if !negX || iy+64<<20 >= ix {
		z = atan(math.Abs(y / x))
	}
	switch {
	case !negX:
		return signed(z)
	case !negY:
		return float64(pi - float64(z-piLo))
	}
	return float64(float64(z-piLo) - pi)
}
