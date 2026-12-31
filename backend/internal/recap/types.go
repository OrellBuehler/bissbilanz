package recap

const Version = 1

// Input is RecapInput. The JSON names are a contract with released apps.
type Input struct {
	Year        int          `json:"year"`
	TimeZone    string       `json:"timeZone"`
	WaterGoalML float64      `json:"waterGoalMl"`
	Earlier     Earlier      `json:"earlier"`
	Entries     []Entry      `json:"entries"`
	Weights     []Weighing   `json:"weights"`
	Sleep       []Night      `json:"sleep"`
	Supplements []Supplement `json:"supplements"`
	Water       []Water      `json:"water"`
	Fasts       []Fast       `json:"fasts"`
}

type Earlier struct {
	Days  int      `json:"days"`
	Foods []string `json:"foods"`
}

type Entry struct {
	Date       string  `json:"date"`
	Meal       string  `json:"meal"`
	Food       *string `json:"food"`
	Name       *string `json:"name"`
	Calories   float64 `json:"calories"`
	Protein    float64 `json:"protein"`
	Carbs      float64 `json:"carbs"`
	Fat        float64 `json:"fat"`
	Fiber      float64 `json:"fiber"`
	EatenAt    *string `json:"eatenAt"`
	Supplement bool    `json:"supplement"`
}

type Weighing struct {
	Date string  `json:"date"`
	Kg   float64 `json:"kg"`
}

type Night struct {
	Date     string  `json:"date"`
	Minutes  float64 `json:"minutes"`
	Bedtime  *string `json:"bedtime"`
	WakeTime *string `json:"wakeTime"`
}

type Supplement struct {
	Date string `json:"date"`
	Name string `json:"name"`
}

type Water struct {
	Date string  `json:"date"`
	ML   float64 `json:"ml"`
}

type Fast struct {
	StartedAt string `json:"startedAt"`
	EndedAt   string `json:"endedAt"`
}

type Recap struct {
	Version     int          `json:"version"`
	Year        int          `json:"year"`
	Days        Days         `json:"days"`
	Meals       int          `json:"meals"`
	Energy      Energy       `json:"energy"`
	Macros      Macros       `json:"macros"`
	Foods       *Foods       `json:"foods"`
	Clock       *Clock       `json:"clock"`
	NewFoods    *NewFoods    `json:"newFoods"`
	Feast       *Feast       `json:"feast"`
	Water       *WaterYear   `json:"water"`
	Fasting     *Fasting     `json:"fasting"`
	Supplements *Supplements `json:"supplements"`
	Sleep       *Sleep       `json:"sleep"`
	Weight      *Weight      `json:"weight"`
	Type        Type         `json:"type"`
}

type Streak struct {
	Days int `json:"days"`
	From int `json:"from"`
	To   int `json:"to"`
}

type Days struct {
	Logged int    `json:"logged"`
	Total  int    `json:"total"`
	Map    string `json:"map"`
	Streak Streak `json:"streak"`
}

type Energy struct {
	Calories float64 `json:"calories"`
	Average  float64 `json:"average"`
}

type Macros struct {
	Protein float64 `json:"protein"`
	Carbs   float64 `json:"carbs"`
	Fat     float64 `json:"fat"`
	Fiber   float64 `json:"fiber"`
}

type FoodItem struct {
	Name  string `json:"name"`
	Count int    `json:"count"`
	Weeks []int  `json:"weeks"`
}

type Overtook struct {
	Name  string `json:"name"`
	Month int    `json:"month"`
}

type Foods struct {
	Items    []*FoodItem `json:"items"`
	Overtook *Overtook   `json:"overtook"`
}

type ClockMeal struct {
	Meal   string  `json:"meal"`
	Count  int     `json:"count"`
	Minute float64 `json:"minute"`
	Spread float64 `json:"spread"`
}

type Clock struct {
	Points   [][3]int    `json:"points"`
	Meals    []ClockMeal `json:"meals"`
	Punctual *int        `json:"punctual"`
}

type NewFoods struct {
	Kind      string   `json:"kind"`
	Total     int      `json:"total"`
	Months    []int    `json:"months"`
	PeakMonth int      `json:"peakMonth"`
	Examples  []string `json:"examples"`
}

type FeastItem struct {
	Name     *string `json:"name"`
	Calories float64 `json:"calories"`
}

type Feast struct {
	Day      int         `json:"day"`
	Calories float64     `json:"calories"`
	Items    []FeastItem `json:"items"`
	Daily    []float64   `json:"daily"`
}

type WaterYear struct {
	TotalML   float64    `json:"totalMl"`
	AverageML float64    `json:"averageMl"`
	Days      int        `json:"days"`
	GoalDays  int        `json:"goalDays"`
	GoalML    float64    `json:"goalMl"`
	Weeks     []*float64 `json:"weeks"`
}

type LongestFast struct {
	Day   int     `json:"day"`
	Hours float64 `json:"hours"`
}

type Fasting struct {
	Count        int          `json:"count"`
	Hours        float64      `json:"hours"`
	Longest      LongestFast  `json:"longest"`
	AverageHours float64      `json:"averageHours"`
	Fasts        [][2]float64 `json:"fasts"`
}

type SupplementDays struct {
	Name string `json:"name"`
	Days int    `json:"days"`
}

type Supplements struct {
	Taken  int              `json:"taken"`
	Days   int              `json:"days"`
	Items  []SupplementDays `json:"items"`
	Streak int              `json:"streak"`
}

type LongestNight struct {
	Day     int     `json:"day"`
	Minutes float64 `json:"minutes"`
}

type Sleep struct {
	Nights              int          `json:"nights"`
	TotalMinutes        float64      `json:"totalMinutes"`
	AverageMinutes      float64      `json:"averageMinutes"`
	WeekendExtraMinutes *float64     `json:"weekendExtraMinutes"`
	Longest             LongestNight `json:"longest"`
	Bars                [][2]float64 `json:"bars"`
	Bedtime             *float64     `json:"bedtime"`
	WakeTime            *float64     `json:"wakeTime"`
}

type Weight struct {
	FromKg    float64      `json:"fromKg"`
	ToKg      float64      `json:"toKg"`
	ChangeKg  float64      `json:"changeKg"`
	FromMonth int          `json:"fromMonth"`
	Points    [][2]float64 `json:"points"`
	Eaten     *float64     `json:"eaten"`
	Burned    *float64     `json:"burned"`
}

// Type's Reasons are the Reason structs below, one of each kind at most.
type Type struct {
	Key     string `json:"key"`
	Reasons []any  `json:"reasons"`
}

type Punctual struct {
	Kind    string  `json:"kind"`
	Meal    string  `json:"meal"`
	Percent float64 `json:"percent"`
	Minute  float64 `json:"minute"`
}

type Explorer struct {
	Kind  string `json:"kind"`
	Foods int    `json:"foods"`
}

// Share is the reason of the loyalist and the cook.
type Share struct {
	Kind    string  `json:"kind"`
	Percent float64 `json:"percent"`
}

type Weekender struct {
	Kind    string  `json:"kind"`
	Percent float64 `json:"percent"`
	More    bool    `json:"more"`
}

type TopFood struct {
	Kind    string  `json:"kind"`
	Name    string  `json:"name"`
	Percent float64 `json:"percent"`
}

type Run struct {
	Kind string `json:"kind"`
	Days int    `json:"days"`
}
