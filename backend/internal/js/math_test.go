package js

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"testing"
)

// The inputs of backend/tools/math-vectors.ts, generated the same way.
type mathInputs struct{ state uint32 }

func (g *mathInputs) next() uint32 {
	g.state += 0x6d2b79f5
	t := (g.state ^ g.state>>15) * (g.state | 1)
	t ^= t + (t^t>>7)*(t|61)
	return t ^ t>>14
}

func (g *mathInputs) anyBits() float64 {
	hi := uint64(g.next())
	return math.Float64frombits(hi<<32 | uint64(g.next()))
}

func (g *mathInputs) unit() float64 {
	hi := float64(g.next()) * 0x1p21
	return float64(hi+float64(g.next()>>11)) / 0x1p53
}

func (g *mathInputs) uniform(low, high float64) float64 {
	return low + float64(g.unit()*(high-low))
}

func (g *mathInputs) below(n int) int { return int(g.next() % uint32(n)) }

var mathSpecials = []float64{
	0, math.Copysign(0, -1), 1, -1, 0.5, -0.5, 2, -2, math.Inf(1), math.Inf(-1), math.NaN(), 5e-324, -5e-324,
	2.2250738585072014e-308, 1e308, -1e308, 709.782712893384, -708.3964185322641, -745.1332191019411, 1024, -1075,
	1e-20, 1e22, 3, 1000, 1001, math.Pi, math.Pi / 4, 6381956970095103 * 0x1p797,
}

func (g *mathInputs) special() float64 { return mathSpecials[g.below(len(mathSpecials))] }

func (g *mathInputs) quarter() float64 {
	x := float64(float64(g.below(64)-32)*math.Pi) / 2
	bits := math.Float64bits(x)
	low := uint32(bits) + uint32(g.below(9)-4)
	return math.Float64frombits(bits&^uint64(1<<32-1) | uint64(low))
}

func minuteAngle(m int) float64 { return float64(float64(2*math.Pi)*float64(m)) / 1440 }

func (g *mathInputs) sums() (sin, cos float64) {
	centre := g.below(1440)
	spread := []int{1, 20, 200, 720, 1440}[g.below(5)]
	for n := 1 + g.below(30); n > 0; n-- {
		angle := minuteAngle((centre + g.below(spread)) % 1440)
		sin += Sin(angle)
		cos += Cos(angle)
	}
	return sin, cos
}

func (g *mathInputs) angle(i int) float64 {
	if i < 1440 {
		return minuteAngle(i)
	}
	switch i % 6 {
	case 0:
		return g.uniform(-4*math.Pi, 4*math.Pi)
	case 1:
		return g.uniform(-1e6, 1e6)
	case 2:
		return g.anyBits()
	case 3:
		return g.quarter()
	case 4:
		return g.uniform(-1, 1)
	}
	return g.special()
}

func TestMath(t *testing.T) {
	data, err := os.ReadFile("testdata/math.json")
	if err != nil {
		t.Fatal(err)
	}
	var recorded map[string][]string
	if err := json.Unmarshal(data, &recorded); err != nil {
		t.Fatal(err)
	}
	one := func(fn func(float64) float64, x func(g *mathInputs, i int) float64) func(*mathInputs, int) []float64 {
		return func(g *mathInputs, i int) []float64 {
			v := x(g, i)
			return []float64{v, fn(v)}
		}
	}
	// In the order of the recorder, which seeds by position.
	functions := []struct {
		name string
		call func(g *mathInputs, i int) []float64
	}{
		{"sin", one(Sin, (*mathInputs).angle)},
		{"cos", one(Cos, (*mathInputs).angle)},
		{"atan2", func(g *mathInputs, i int) []float64 {
			var y, x float64
			switch i % 6 {
			case 0, 1:
				y, x = g.sums()
			case 2:
				y = g.anyBits()
				x = g.anyBits()
			case 3:
				y = g.uniform(-100, 100)
				x = g.uniform(-100, 100)
			case 4:
				y, x = g.uniform(-10, 10), 1
			default:
				y = g.special()
				x = g.special()
			}
			return []float64{y, x, Atan2(y, x)}
		}},
		{"exp", one(Exp, func(g *mathInputs, i int) float64 {
			switch i % 6 {
			case 0:
				return g.uniform(-40, 10)
			case 1:
				return g.uniform(-750, 712)
			case 2:
				return g.anyBits()
			case 3:
				return g.uniform(-1, 1)
			case 4:
				return g.uniform(-746, -707)
			}
			return g.special()
		})},
		{"log", one(Log, func(g *mathInputs, i int) float64 {
			switch i % 6 {
			case 0:
				return g.uniform(0, 2)
			case 1:
				return g.uniform(0.93, 1.07)
			case 2:
				return g.anyBits()
			case 3:
				return g.uniform(0, 1e6)
			case 4:
				return float64(g.below(1000)) * 5e-324
			}
			return g.special()
		})},
		{"pow", func(g *mathInputs, i int) []float64 {
			var x, y float64
			switch i % 8 {
			case 0:
				x = g.uniform(0, 100)
				y = g.uniform(-20, 20)
			case 1:
				x = g.uniform(-100, 100)
				y = float64(g.below(1100) - 50)
			case 2:
				x = g.anyBits()
				y = g.anyBits()
			case 3:
				x = g.uniform(0, 1e6)
				y = []float64{0.5, -0.5, 1.5, 2, 1.0 / 3, -1, -2}[g.below(7)]
			case 4:
				x = g.uniform(0.999, 1.001)
				y = g.uniform(-1e6, 1e6)
			case 5:
				x = g.special()
				y = g.special()
			case 6:
				x, y = 10, float64(g.below(40)-20)
			default:
				x = g.uniform(-10, 10)
				y = g.uniform(-10, 10)
			}
			return []float64{x, y, Pow(x, y)}
		}},
	}
	for seed, f := range functions {
		g := &mathInputs{uint32(seed + 1)}
		for block, want := range recorded[f.name] {
			hash := uint32(0x811c9dc5)
			for n := range 1000 {
				row := f.call(g, block*1000+n)
				bits := math.Float64bits(row[len(row)-1])
				if math.IsNaN(row[len(row)-1]) {
					bits = 0x7ff8000000000000
				}
				hash = (hash ^ uint32(bits)) * 16777619
				hash = (hash ^ uint32(bits>>32)) * 16777619
			}
			if got := fmt.Sprintf("%08x", hash); got != want {
				t.Errorf("%s: block %d differs, print it with MATH_DUMP=%s:%d", f.name, block, f.name, block)
			}
		}
		if len(recorded[f.name]) < 20 {
			t.Errorf("%s: no vectors", f.name)
		}
	}
}
