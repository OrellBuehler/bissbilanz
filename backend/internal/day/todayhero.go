package day

import (
	"math"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

var TodayHeroFigures = []string{"remaining", "eaten", "budget"}

const DefaultTodayHeroFigure = "remaining"

// TodayHeroFigure reads anything it does not know as calories left.
func TodayHeroFigure(value string) string {
	if slices.Contains(TodayHeroFigures, value) {
		return value
	}
	return DefaultTodayHeroFigure
}

type HeroCaption struct {
	Kind  string  `json:"kind"`
	Value float64 `json:"value"`
}

type Hero struct {
	Eaten        float64      `json:"eaten"`
	Goal         *float64     `json:"goal"`
	Over         bool         `json:"over"`
	Progress     *float64     `json:"progress"`
	ActivityNote *float64     `json:"activityNote"`
	Figure       float64      `json:"figure"`
	Label        string       `json:"label"`
	Tone         string       `json:"tone"`
	LeftCaption  *HeroCaption `json:"leftCaption"`
	RightCaption *HeroCaption `json:"rightCaption"`
}

type HeroInput struct {
	Mode          string   `json:"mode"`
	Eaten         float64  `json:"eaten"`
	Goal          *float64 `json:"goal"`
	ActivityBonus float64  `json:"activityBonus"`
}

// TodayHero is the headline of Today.
func TodayHero(in HeroInput) Hero {
	eaten := js.Round(in.Eaten)
	var rounded float64
	if in.Goal != nil {
		rounded = js.Round(*in.Goal)
	}
	if !(rounded > 0) {
		return Hero{Eaten: eaten, Figure: eaten, Label: "kcal", Tone: "accent"}
	}
	goal := rounded
	left := goal - eaten
	progress := eaten / goal
	hero := Hero{Eaten: eaten, Goal: &goal, Over: left < 0, Progress: &progress}
	if in.ActivityBonus > 0 {
		bonus := in.ActivityBonus
		hero.ActivityNote = &bonus
	}
	balance := &HeroCaption{"left", math.Abs(left)}
	overTone := "accent"
	if hero.Over {
		balance.Kind, overTone = "over", "destructive"
	}
	switch TodayHeroFigure(in.Mode) {
	case "eaten":
		hero.Figure, hero.Label, hero.Tone = eaten, "eaten", overTone
		hero.LeftCaption, hero.RightCaption = balance, &HeroCaption{"goal", goal}
	case "budget":
		hero.Figure, hero.Label, hero.Tone = goal, "budget", "accent"
		hero.LeftCaption, hero.RightCaption = &HeroCaption{"eaten", eaten}, balance
	default:
		hero.Figure, hero.Label, hero.Tone = math.Abs(left), "left", overTone
		if hero.Over {
			hero.Label = "over"
		}
		hero.LeftCaption, hero.RightCaption = &HeroCaption{"eaten", eaten}, &HeroCaption{"goal", goal}
	}
	return hero
}
