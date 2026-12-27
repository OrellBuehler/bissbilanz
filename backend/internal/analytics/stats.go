package analytics

import (
	"math"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// StudentTwoSidedP is the two-sided p-value of a Student t statistic.
func StudentTwoSidedP(t, df float64) float64 {
	if df <= 0 || math.IsInf(t, 0) || math.IsNaN(t) {
		return 1
	}
	x := df / float64(df+float64(t*t))
	return min(1, max(0, incompleteBeta(df/2, 0.5, x)))
}

// StudentT95 is the two-sided 95% quantile of Student's t.
func StudentT95(df float64) float64 {
	low, high := 0.0, 100.0
	for range 60 {
		mid := float64(low+high) / 2
		if StudentTwoSidedP(mid, df) > 0.05 {
			low = mid
		} else {
			high = mid
		}
	}
	return float64(low+high) / 2
}

type Welch struct {
	T      float64 `json:"t"`
	DF     float64 `json:"df"`
	PValue float64 `json:"pValue"`
}

// WelchTTest is welchTTest.
func WelchTTest(a, b []float64) Welch {
	na, nb := float64(len(a)), float64(len(b))
	if na < 2 || nb < 2 {
		return Welch{0, 0, 1}
	}
	ma, mb := mean(a), mean(b)
	va, vb := deviation(a, ma, na-1), deviation(b, mb, nb-1)
	se2 := float64(va/na) + float64(vb/nb)
	if se2 == 0 {
		return Welch{0, na + nb - 2, 1}
	}
	t := float64(ma-mb) / math.Sqrt(se2)
	df := float64(se2*se2) / float64(float64(va*va)/float64(float64(na*na)*(na-1))+
		float64(vb*vb)/float64(float64(nb*nb)*(nb-1)))
	return Welch{t, df, StudentTwoSidedP(t, df)}
}

func incompleteBeta(a, b, x float64) float64 {
	switch {
	case x < 0 || x > 1 || x == 0:
		return 0
	case x == 1:
		return 1
	}
	lbeta := float64(float64(lgamma(a)+lgamma(b)) - lgamma(a+b))
	bt := js.Exp(float64(float64(float64(a*js.Log(x))+float64(b*js.Log(1-x))) - lbeta))
	if x < float64(a+1)/float64(a+b+2) {
		return float64(bt*betaCF(a, b, x)) / a
	}
	return 1 - float64(float64(bt*betaCF(b, a, 1-x))/b)
}

func betaCF(a, b, x float64) float64 {
	const eps = 3e-7
	floor := func(v float64) float64 {
		if math.Abs(v) < 1e-30 {
			return 1e-30
		}
		return v
	}
	qab, qap, qam := float64(a+b), float64(a+1), float64(a-1)
	c := 1.0
	d := floor(1 - float64(float64(qab*x)/qap))
	d = 1 / d
	h := d
	step := func(aa float64) float64 {
		d = floor(1 + float64(aa*d))
		c = floor(1 + float64(aa/c))
		d = 1 / d
		return float64(d * c)
	}
	for m := 1.0; m <= 200; m++ {
		m2 := float64(2 * m)
		h = float64(h * step(float64(float64(m*(b-m))*x)/float64((qam+m2)*(a+m2))))
		del := step(float64(float64(-(a+m)*(qab+m))*x) / float64((a+m2)*(qap+m2)))
		h = float64(h * del)
		if math.Abs(del-1) < eps {
			break
		}
	}
	return h
}

var lanczos = [...]float64{
	0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
	-176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
	1.5056327351493116e-7,
}

func lgamma(z float64) float64 {
	if z < 0.5 {
		return float64(js.Log(math.Pi/js.Sin(float64(math.Pi*z))) - lgamma(1-z))
	}
	z = float64(z - 1)
	x := lanczos[0]
	for i := 1; i < len(lanczos); i++ {
		x += lanczos[i] / float64(z+float64(i))
	}
	t := float64(float64(z+7) + 0.5)
	head := float64(float64(0.5*js.Log(2*math.Pi)) + float64(float64(z+0.5)*js.Log(t)))
	return float64(float64(head-t) + js.Log(x))
}
