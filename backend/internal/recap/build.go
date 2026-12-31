package recap

import (
	"cmp"
	"math"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/analytics"
	"github.com/OrellBuehler/bissbilanz/backend/internal/intl"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

const (
	dayMillis     = 86_400_000
	minutesPerDay = 1440
)

var mainMeals = []string{"Breakfast", "Lunch", "Dinner"}

func sum(values []float64) float64 {
	total := 0.0
	for _, v := range values {
		total += v
	}
	return total
}

func mean(values []float64) float64 {
	if len(values) == 0 {
		return 0
	}
	return sum(values) / float64(len(values))
}

func round1(v float64) float64  { return js.Round(float64(v*10)) / 10 }
func clamp01(v float64) float64 { return min(1, max(0, v)) }
func between(v, low, high float64) float64 {
	return clamp01(float64(v-low) / float64(high-low))
}

func quantile(values []float64, q float64) float64 {
	sorted := slices.Clone(values)
	slices.Sort(sorted)
	at := float64(float64(len(sorted)-1) * q)
	low := int(math.Floor(at))
	next := sorted[low]
	if low+1 < len(sorted) {
		next = sorted[low+1]
	}
	return float64(sorted[low] + float64(float64(next-sorted[low])*float64(at-float64(low))))
}

func median(values []float64) float64 { return quantile(values, 0.5) }

func longestRun(days []int) Streak {
	var best Streak
	from, previous := -1, -2
	sorted := slices.Clone(days)
	slices.Sort(sorted)
	for _, day := range slices.Compact(sorted) {
		if day != previous+1 {
			from = day
		}
		previous = day
		if day-from+1 > best.Days {
			best = Streak{day - from + 1, from, day}
		}
	}
	return best
}

// groupBy keeps the groups in the order their first item came.
func groupBy[T any, K comparable](items []T, key func(T) K) (keys []K, groups [][]T) {
	at := map[K]int{}
	for _, item := range items {
		k := key(item)
		i, seen := at[k]
		if !seen {
			i = len(groups)
			at[k] = i
			keys = append(keys, k)
			groups = append(groups, nil)
		}
		groups[i] = append(groups[i], item)
	}
	return keys, groups
}

type calendar struct {
	start float64
	total int
	zone  *time.Location
}

func newCalendar(year int, zone string) (calendar, error) {
	at, err := intl.Zone(zone)
	if err != nil {
		return calendar{}, err
	}
	start := js.Millis(time.Date(year, 1, 1, 0, 0, 0, 0, time.UTC))
	end := js.Millis(time.Date(year+1, 1, 1, 0, 0, 0, 0, time.UTC))
	return calendar{start, int(js.Round((end - start) / dayMillis)), at}, nil
}

// index is the day of the year, -1 for a date nobody can read.
func (c calendar) index(date string) int {
	at, ok := js.ParseDate(date + "T00:00:00Z")
	if !ok {
		return -1
	}
	return int(js.Round((js.Millis(at) - c.start) / dayMillis))
}

func (c calendar) inYear(day int) bool { return day >= 0 && day < c.total }
func (c calendar) utc(day int) time.Time {
	return js.FromMillis(c.start + float64(day)*dayMillis)
}
func (c calendar) month(day int) int { return int(c.utc(day).Month()) - 1 }
func (c calendar) isWeekend(day int) bool {
	weekday := c.utc(day).Weekday()
	return weekday == time.Sunday || weekday == time.Saturday
}

// local is the day of the year and the minute of an instant in the user's zone.
func (c calendar) local(instant *string) (day, minute int, ok bool) {
	if instant == nil || *instant == "" {
		return 0, 0, false
	}
	at, ok := js.ParseDate(*instant)
	if !ok {
		return 0, 0, false
	}
	t := at.In(c.zone)
	date := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
	day = -1
	if t.Year() >= 1000 && t.Year() <= 9999 {
		day = int(js.Round((js.Millis(date) - c.start) / dayMillis))
	}
	return day, t.Hour()*60 + t.Minute(), true
}

type dated[T any] struct {
	row T
	day int
}

func inCalendar[T any](rows []T, date func(T) string, cal calendar) []dated[T] {
	var out []dated[T]
	for _, row := range rows {
		if day := cal.index(date(row)); cal.inYear(day) {
			out = append(out, dated[T]{row, day})
		}
	}
	slices.SortStableFunc(out, func(a, b dated[T]) int { return a.day - b.day })
	return out
}

func daysOf[T any](rows []dated[T]) []int {
	days := make([]int, len(rows))
	for i, r := range rows {
		days[i] = r.day
	}
	return days
}

func distinctDays[T any](rows []dated[T]) int {
	seen := map[int]bool{}
	for _, r := range rows {
		seen[r.day] = true
	}
	return len(seen)
}

type eatenEntry = dated[Entry]

var mealWords = []string{
	"breakfast", "brunch", "lunch", "dinner", "supper", "snack", "snacks", "meal",
	"frühstück", "zmorge", "znüni", "mittagessen", "zmittag", "zvieri",
	"abendessen", "znacht", "abendbrot", "zwischenmahlzeit", "essen", "mahlzeit",
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func isNamedFood(e eatenEntry) bool {
	if e.row.Food == nil || deref(e.row.Name) == "" {
		return false
	}
	if !strings.HasPrefix(*e.row.Food, "quick:") {
		return true
	}
	name := js.ToLower(js.Trim(*e.row.Name))
	return name != js.ToLower(e.row.Meal) && !slices.Contains(mealWords, name)
}

func filter[T any](items []T, keep func(T) bool) []T {
	var out []T
	for _, item := range items {
		if keep(item) {
			out = append(out, item)
		}
	}
	return out
}

func foodKey(e eatenEntry) string       { return *e.row.Food }
func lastName(rows []eatenEntry) string { return deref(rows[len(rows)-1].row.Name) }

func buildFoods(eaten []eatenEntry, cal calendar) *Foods {
	weekCount := int(math.Ceil(float64(cal.total) / 7))
	_, groups := groupBy(filter(eaten, isNamedFood), foodKey)
	items := make([]*FoodItem, len(groups))
	for i, rows := range groups {
		weeks := make([]int, weekCount)
		for _, row := range rows {
			weeks[row.day/7]++
		}
		for w := 1; w < weekCount; w++ {
			weeks[w] += weeks[w-1]
		}
		items[i] = &FoodItem{lastName(rows), len(rows), weeks}
	}
	slices.SortStableFunc(items, func(a, b *FoodItem) int {
		return cmp.Or(b.Count-a.Count, intl.LocaleCompare(a.Name, b.Name))
	})
	if len(filter(items, func(i *FoodItem) bool { return i.Count >= 10 })) < 5 {
		return nil
	}
	shown := map[*FoodItem]bool{}
	for _, item := range items[:min(8, len(items))] {
		shown[item] = true
	}
	for w := 3; w < weekCount; w += 4 {
		ranked := slices.Clone(items)
		slices.SortStableFunc(ranked, func(a, b *FoodItem) int { return b.Weeks[w] - a.Weeks[w] })
		for _, item := range ranked[:min(6, len(ranked))] {
			if item.Weeks[w] > 0 {
				shown[item] = true
			}
		}
	}
	winner := items[0]
	var overtook *Overtook
	for w := weekCount - 1; w >= 4 && overtook == nil; w-- {
		leader := winner
		for _, item := range items {
			if item.Weeks[w] > leader.Weeks[w] {
				leader = item
			}
		}
		if leader != winner {
			overtook = &Overtook{leader.Name, cal.month(min(w*7+6, cal.total-1))}
		}
	}
	return &Foods{filter(items, func(i *FoodItem) bool { return shown[i] }), overtook}
}

type timedMeal struct {
	day    int
	meal   string
	minute int
}

func timedMeals(eaten []eatenEntry, cal calendar) []timedMeal {
	type slot struct {
		day  int
		meal string
	}
	at := map[slot]int{}
	var first []timedMeal
	for _, e := range eaten {
		day, minute, ok := cal.local(e.row.EatenAt)
		if !ok || day != e.day {
			continue
		}
		key := slot{e.day, e.row.Meal}
		i, known := at[key]
		if !known {
			at[key] = len(first)
			first = append(first, timedMeal{e.day, e.row.Meal, minute})
		} else if minute < first[i].minute {
			first[i].minute = minute
		}
	}
	_, byDay := groupBy(first, func(m timedMeal) int { return m.day })
	var out []timedMeal
	for _, meals := range byDay {
		var main []int
		for _, m := range meals {
			if slices.Contains(mainMeals, m.meal) {
				main = append(main, m.minute)
			}
		}
		slices.Sort(main)
		bulk := false
		for i := 1; i < len(main); i++ {
			bulk = bulk || main[i]-main[i-1] < 15
		}
		if !bulk {
			out = append(out, meals...)
		}
	}
	return out
}

func buildClock(timed []timedMeal) *Clock {
	if len(timed) < 100 {
		return nil
	}
	names, groups := groupBy(timed, func(m timedMeal) string { return m.meal })
	indexes := make([]int, len(groups))
	for i := range indexes {
		indexes[i] = i
	}
	slices.SortStableFunc(indexes, func(a, b int) int { return len(groups[b]) - len(groups[a]) })
	order := map[string]int{}
	var meals []ClockMeal
	var candidates []int
	for i, g := range indexes {
		rows := groups[g]
		minutes := make([]float64, len(rows))
		for j, r := range rows {
			minutes[j] = float64(r.minute)
		}
		middle := median(minutes)
		distances := make([]float64, len(minutes))
		for j, m := range minutes {
			distances[j] = math.Abs(m - middle)
		}
		meal := ClockMeal{names[g], len(rows), js.Round(middle), js.Round(quantile(distances, 2.0/3))}
		meals = append(meals, meal)
		order[meal.Meal] = i
		if meal.Meal != "Snacks" && meal.Count >= 40 {
			candidates = append(candidates, i)
		}
	}
	slices.SortStableFunc(candidates, func(a, b int) int { return cmp.Compare(meals[a].Spread, meals[b].Spread) })
	sorted := slices.Clone(timed)
	slices.SortStableFunc(sorted, func(a, b timedMeal) int { return cmp.Or(a.day-b.day, a.minute-b.minute) })
	points := make([][3]int, len(sorted))
	for i, m := range sorted {
		points[i] = [3]int{m.day, m.minute, order[m.meal]}
	}
	clock := &Clock{Points: points, Meals: meals}
	if len(candidates) > 0 {
		clock.Punctual = &candidates[0]
	}
	return clock
}

func buildNewFoods(eaten []eatenEntry, earlier Earlier, cal calendar) *NewFoods {
	firstYear := earlier.Days < MinEarlierDays
	known := map[string]bool{}
	if !firstYear {
		for _, key := range earlier.Foods {
			known[key] = true
		}
	}
	stored := filter(eaten, func(e eatenEntry) bool {
		return deref(e.row.Food) != "" && !strings.HasPrefix(*e.row.Food, "quick:") && deref(e.row.Name) != ""
	})
	type first struct {
		name         string
		month, count int
	}
	keys, groups := groupBy(stored, foodKey)
	var firsts []first
	for i, rows := range groups {
		if !known[keys[i]] {
			firsts = append(firsts, first{lastName(rows), cal.month(rows[0].day), len(rows)})
		}
	}
	if len(firsts) < 20 {
		return nil
	}
	months := make([]int, 12)
	for _, food := range firsts {
		months[food.month]++
	}
	opening := -1
	if firstYear {
		opening = slices.IndexFunc(months, func(n int) bool { return n > 0 })
	}
	contest := slices.Clone(months)
	if opening >= 0 {
		contest[opening] = 0
	}
	peak := opening
	if most := slices.Max(contest); most > 0 {
		peak = slices.Index(contest, most)
	}
	ofPeak := filter(firsts, func(f first) bool { return f.month == peak })
	slices.SortStableFunc(ofPeak, func(a, b first) int {
		return cmp.Or(b.count-a.count, intl.LocaleCompare(a.name, b.name))
	})
	examples := []string{}
	for _, f := range ofPeak[:min(2, len(ofPeak))] {
		examples = append(examples, f.name)
	}
	kind := "new"
	if firstYear {
		kind = "different"
	}
	return &NewFoods{kind, len(firsts), months, peak, examples}
}

func buildFeast(eaten []eatenEntry, daily []float64) *Feast {
	plausible := make([]float64, len(daily))
	for i, kcal := range daily {
		if kcal <= 12_000 {
			plausible[i] = kcal
		}
	}
	day := slices.Index(plausible, slices.Max(plausible))
	if day < 0 || plausible[day] <= 0 {
		return nil
	}
	_, groups := groupBy(filter(eaten, func(e eatenEntry) bool { return e.day == day }),
		func(e eatenEntry) string { return deref(e.row.Food) })
	items := []FeastItem{}
	for _, rows := range groups {
		calories := 0.0
		for _, r := range rows {
			calories += r.row.Calories
		}
		if rounded := js.Round(calories); rounded > 0 {
			items = append(items, FeastItem{rows[0].row.Name, rounded})
		}
	}
	slices.SortStableFunc(items, func(a, b FeastItem) int { return cmp.Compare(b.Calories, a.Calories) })
	rounded := make([]float64, len(daily))
	for i, v := range daily {
		rounded[i] = js.Round(v)
	}
	return &Feast{day, js.Round(plausible[day]), items[:min(6, len(items))], rounded}
}

func buildWater(rows []dated[Water], goalML float64, cal calendar) *WaterYear {
	weeks := make([][]float64, int(math.Ceil(float64(cal.total)/7)))
	total, goalDays := 0.0, 0
	for _, r := range rows {
		weeks[r.day/7] = append(weeks[r.day/7], r.row.ML)
		total += r.row.ML
		if r.row.ML >= goalML {
			goalDays++
		}
	}
	averages := make([]*float64, len(weeks))
	for i, week := range weeks {
		if len(week) > 0 {
			v := js.Round(mean(week))
			averages[i] = &v
		}
	}
	return &WaterYear{js.Round(total), js.Round(total / float64(len(rows))), len(rows), goalDays, goalML, averages}
}

type fastDay struct {
	day   int
	hours float64
}

func buildFasting(fasts []fastDay) *Fasting {
	longest, hours := fasts[0], 0.0
	points := make([][2]float64, len(fasts))
	for i, f := range fasts {
		if f.hours > longest.hours {
			longest = f
		}
		hours += f.hours
		points[i] = [2]float64{float64(f.day), round1(f.hours)}
	}
	return &Fasting{
		len(fasts), js.Round(hours), LongestFast{longest.day, round1(longest.hours)},
		round1(hours / float64(len(fasts))), points,
	}
}

func buildSupplements(rows []dated[Supplement]) *Supplements {
	names, groups := groupBy(rows, func(r dated[Supplement]) string { return r.row.Name })
	items := make([]SupplementDays, len(groups))
	for i, taken := range groups {
		items[i] = SupplementDays{names[i], distinctDays(taken)}
	}
	slices.SortStableFunc(items, func(a, b SupplementDays) int {
		return cmp.Or(b.Days-a.Days, intl.LocaleCompare(a.Name, b.Name))
	})
	return &Supplements{len(rows), distinctDays(rows), items[:min(5, len(items))], longestRun(daysOf(rows)).Days}
}

func buildSleep(rows []dated[Night], cal calendar) *Sleep {
	sinceNoon := func(minute float64) float64 { return math.Mod(minute+minutesPerDay/2, minutesPerDay) }
	var weekend, week, bedtimes, wakeTimes []float64
	longest, total := rows[0], 0.0
	bars := make([][2]float64, len(rows))
	for i, n := range rows {
		if cal.isWeekend(n.day) {
			weekend = append(weekend, n.row.Minutes)
		} else {
			week = append(week, n.row.Minutes)
		}
		if n.row.Minutes > longest.row.Minutes {
			longest = n
		}
		total += n.row.Minutes
		bars[i] = [2]float64{float64(n.day), js.Round(n.row.Minutes)}
		if _, minute, ok := cal.local(n.row.Bedtime); ok {
			bedtimes = append(bedtimes, sinceNoon(float64(minute)))
		}
		if _, minute, ok := cal.local(n.row.WakeTime); ok {
			wakeTimes = append(wakeTimes, float64(minute))
		}
	}
	enough := func(times []float64) bool { return float64(len(times)) >= float64(float64(len(rows))*0.6) }
	sleep := &Sleep{
		Nights: len(rows), TotalMinutes: js.Round(total), AverageMinutes: js.Round(total / float64(len(rows))),
		Longest: LongestNight{longest.day, js.Round(longest.row.Minutes)}, Bars: bars,
	}
	if len(weekend) >= 8 && len(week) >= 8 {
		extra := js.Round(mean(weekend) - mean(week))
		sleep.WeekendExtraMinutes = &extra
	}
	if enough(bedtimes) {
		v := js.Round(sinceNoon(median(bedtimes)))
		sleep.Bedtime = &v
	}
	if enough(wakeTimes) {
		v := js.Round(median(wakeTimes))
		sleep.WakeTime = &v
	}
	return sleep
}

func buildWeight(rows []dated[Weighing], daily []float64, cal calendar) *Weight {
	first, last := rows[0].day, rows[len(rows)-1].day
	var head, tail []float64
	points := make([][2]float64, len(rows))
	for i, r := range rows {
		if r.day <= first+13 {
			head = append(head, r.row.Kg)
		}
		if r.day >= last-13 {
			tail = append(tail, r.row.Kg)
		}
		points[i] = [2]float64{float64(r.day), round1(r.row.Kg)}
	}
	from, to := mean(head), mean(tail)
	span := last - first + 1
	logged := filter(daily[first:last+1], func(kcal float64) bool { return kcal > 0 })
	typical := 0.0
	if len(logged) > 0 {
		typical = median(logged)
	}
	complete := filter(logged, func(kcal float64) bool { return kcal >= float64(typical*0.4) })
	eaten := mean(complete)
	gained := float64(float64(to-from) * analytics.KcalPerKgFat)
	burned := float64(eaten - gained/float64(max(1, span-14)))
	weight := &Weight{
		FromKg: round1(from), ToKg: round1(to), ChangeKg: round1(round1(to) - round1(from)),
		FromMonth: cal.month(first), Points: points,
	}
	if span >= 90 && float64(len(complete)) >= float64(float64(span)*0.7) && burned >= 1000 && burned <= 6000 {
		e, b := js.Round(eaten), js.Round(burned)
		weight.Eaten, weight.Burned = &e, &b
	}
	return weight
}

func share(part, whole int) float64 {
	if whole > 0 {
		return float64(part) / float64(whole)
	}
	return 0
}

func percent(v float64) float64 { return js.Round(float64(v * 100)) }

func buildType(eaten []eatenEntry, timed []timedMeal, days Days, clock *Clock, daily []float64, cal calendar) Type {
	named := filter(eaten, isNamedFood)
	_, groups := groupBy(named, foodKey)
	counts := make([]int, len(groups))
	for i, rows := range groups {
		counts[i] = len(rows)
	}
	slices.SortFunc(counts, func(a, b int) int { return b - a })

	var regular *ClockMeal
	if clock != nil && clock.Punctual != nil {
		regular = &clock.Meals[*clock.Punctual]
	}
	near := 0.0
	if regular != nil {
		close := filter(timed, func(m timedMeal) bool {
			return m.meal == regular.Meal && math.Abs(float64(m.minute)-regular.Minute) <= 30
		})
		near = share(len(close), regular.Count)
	}
	five := 0
	for _, n := range counts[:min(5, len(counts))] {
		five += n
	}
	topFive := share(five, len(named))
	cooked := share(len(filter(named, func(e eatenEntry) bool { return strings.HasPrefix(*e.row.Food, "recipe:") })), len(named))
	kcal := func(weekend bool) float64 {
		var values []float64
		for day, v := range daily {
			if v > 0 && cal.isWeekend(day) == weekend {
				values = append(values, v)
			}
		}
		return mean(values)
	}
	swing := 0.0
	if kcal(false) > 0 && kcal(true) > 0 {
		swing = float64(kcal(true)/kcal(false)) - 1
	}
	type candidate struct {
		key    string
		score  float64
		reason any
	}
	var punctual any
	if regular != nil {
		punctual = Punctual{"punctual", regular.Meal, percent(near), regular.Minute}
	}
	candidates := []candidate{
		{"clockwork", between(near, 0.5, 0.95), punctual},
		{"explorer", between(share(len(counts), days.Logged), 0.4, 1.4), Explorer{"explorer", len(counts)}},
		{"loyalist", between(topFive, 0.25, 0.65), Share{"loyalist", percent(topFive)}},
		{"cook", between(cooked, 0.08, 0.4), Share{"cook", percent(cooked)}},
		{"weekender", between(math.Abs(swing), 0.08, 0.35), Weekender{"weekender", percent(math.Abs(swing)), swing > 0}},
	}
	best := candidates[0]
	for _, c := range candidates[1:] {
		if c.score > best.score {
			best = c
		}
	}
	reasons := []any{}
	if best.reason != nil {
		reasons = append(reasons, best.reason)
	}
	favourite, favouriteDays := "", 0
	for _, rows := range groups {
		if n := distinctDays(rows); n > favouriteDays {
			favourite, favouriteDays = lastName(rows), n
		}
	}
	if favouriteDays > 0 {
		reasons = append(reasons, TopFood{"topFood", favourite, percent(share(favouriteDays, days.Logged))})
	}
	reasons = append(reasons, Run{"streak", days.Streak.Days})
	return Type{best.key, reasons}
}

// relevant is the rows of a feature used often enough to be a habit, else none.
func relevant[T any](habit string, rows []dated[T], diaryWeeks int) []dated[T] {
	if IsHabit(habit, daysOf(rows), diaryWeeks) {
		return rows
	}
	return nil
}

// Build is buildRecap: nil for a year with too few logged days, an error for a
// zone nobody knows.
func Build(input Input) (*Recap, error) {
	cal, err := newCalendar(input.Year, input.TimeZone)
	if err != nil {
		return nil, err
	}
	entries := inCalendar(input.Entries, func(e Entry) string { return e.Date }, cal)
	eaten := filter(entries, func(e eatenEntry) bool { return !e.row.Supplement })
	logged := map[int]bool{}
	for _, e := range eaten {
		logged[e.day] = true
	}
	if len(logged) < MinLoggedDays {
		return nil, nil
	}
	loggedDays := daysOf(eaten)
	weeks := ActiveWeeks(loggedDays)

	daily := make([]float64, cal.total)
	var totals Macros
	calories := 0.0
	for _, e := range entries {
		if !logged[e.day] {
			continue
		}
		daily[e.day] += e.row.Calories
		calories += e.row.Calories
		totals.Protein += e.row.Protein
		totals.Carbs += e.row.Carbs
		totals.Fat += e.row.Fat
		totals.Fiber += e.row.Fiber
	}

	var marks strings.Builder
	for d := range cal.total {
		n := 0
		if logged[d] {
			n = 1
		}
		marks.WriteString(strconv.Itoa(n))
	}
	days := Days{len(logged), cal.total, marks.String(), longestRun(loggedDays)}
	timed := timedMeals(eaten, cal)
	clock := buildClock(timed)
	foods := buildFoods(eaten, cal)

	water := relevant("water", filter(
		inCalendar(input.Water, func(r Water) string { return r.Date }, cal),
		func(r dated[Water]) bool { return r.row.ML > 0 }), weeks)
	sleep := relevant("sleep", inCalendar(input.Sleep, func(r Night) string { return r.Date }, cal), weeks)
	supplements := relevant("supplements", inCalendar(input.Supplements, func(r Supplement) string { return r.Date }, cal), weeks)
	weight := relevant("weight", inCalendar(input.Weights, func(r Weighing) string { return r.Date }, cal), weeks)

	var fasts []fastDay
	var fastDays []int
	for _, f := range input.Fasts {
		day, _, ok := cal.local(&f.EndedAt)
		if !ok {
			day = -1
		}
		start, okStart := js.ParseDate(f.StartedAt)
		end, _ := js.ParseDate(f.EndedAt)
		if !cal.inYear(day) || !okStart {
			continue
		}
		if hours := (js.Millis(end) - js.Millis(start)) / 3_600_000; hours >= 1 {
			fasts = append(fasts, fastDay{day, hours})
		}
	}
	slices.SortStableFunc(fasts, func(a, b fastDay) int { return a.day - b.day })
	for _, f := range fasts {
		fastDays = append(fastDays, f.day)
	}

	meals := map[string]bool{}
	for _, e := range eaten {
		meals[strconv.Itoa(e.day)+"|"+e.row.Meal] = true
	}

	recap := &Recap{
		Version: Version,
		Year:    input.Year,
		Days:    days,
		Meals:   len(meals),
		Energy:  Energy{js.Round(calories), js.Round(js.Round(calories) / float64(days.Logged))},
		Macros: Macros{
			js.Round(totals.Protein), js.Round(totals.Carbs), js.Round(totals.Fat), js.Round(totals.Fiber),
		},
		Foods:    foods,
		Clock:    clock,
		NewFoods: buildNewFoods(eaten, input.Earlier, cal),
		Feast:    buildFeast(eaten, daily),
		Type:     buildType(eaten, timed, days, clock, daily, cal),
	}
	if water != nil {
		recap.Water = buildWater(water, input.WaterGoalML, cal)
	}
	if IsHabit("fasting", fastDays, weeks) {
		recap.Fasting = buildFasting(fasts)
	}
	if supplements != nil {
		recap.Supplements = buildSupplements(supplements)
	}
	if sleep != nil {
		recap.Sleep = buildSleep(sleep, cal)
	}
	if weight != nil {
		recap.Weight = buildWeight(weight, daily, cal)
	}
	return recap, nil
}
