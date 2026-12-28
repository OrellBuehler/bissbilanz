package actions

import (
	"math"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/intl"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/messages"
)

// ToLocale is toChatLocale: "en" or "de"; "" stands for no locale.
func ToLocale(locale string) string {
	base := js.ToLower(locale)
	if at := strings.IndexAny(base, "-_"); at >= 0 {
		base = base[:at]
	}
	return messages.Locale(&base)
}

// ToolLabel is toolLabel.
func ToolLabel(name, locale string) string {
	key := "chat_tool_" + name
	if !messages.Has(key) {
		return name
	}
	return messages.Text(locale, key)
}

var shortWeekdays = map[string][7]string{
	"en": {"Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"},
	"de": {"So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"},
}

var shortMonths = [12]string{"Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec"}

// mediumDate is Intl's dateStyle "medium" in en-GB or de-CH. Years before 1 are
// shown as years before Christ, without the era.
func mediumDate(t time.Time, locale string) string {
	year, month, day := t.Date()
	if year <= 0 {
		year = 1 - year
	}
	if locale == "de" {
		return pad(day) + "." + pad(int(month)) + "." + strconv.Itoa(year)
	}
	return strconv.Itoa(day) + " " + shortMonths[month-1] + " " + strconv.Itoa(year)
}

func pad(n int) string {
	if n < 10 {
		return "0" + strconv.Itoa(n)
	}
	return strconv.Itoa(n)
}

var isoDay = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)

// FormatDate is formatDate of a YYYY-MM-DD day; what is no day stays as it is.
func FormatDate(date, locale string) string {
	if !isoDay.MatchString(date) {
		return date
	}
	parsed, ok := js.ParseDate(date + "T00:00:00Z")
	if !ok {
		return date
	}
	return mediumDate(parsed.UTC(), locale)
}

// FormatDateTime is formatDateTime; it fails for a time zone Intl does not know.
func FormatDateTime(instant time.Time, locale, timeZone string) (string, error) {
	zone, err := intl.Zone(timeZone)
	if err != nil {
		return "", err
	}
	local := instant.In(zone)
	return mediumDate(local, locale) + ", " + pad(local.Hour()) + ":" + pad(local.Minute()), nil
}

// FormatWeekday is formatWeekday; 0 is Sunday.
func FormatWeekday(day int, locale string) string {
	return shortWeekdays[locale][((day%7)+7)%7]
}

// FormatNumber is formatNumber with maximumFractionDigits: ICU rounds the
// shortest decimal form of the number, halves away from zero.
func FormatNumber(value float64, locale string, digits int) string {
	switch {
	case math.IsNaN(value):
		return "NaN"
	case math.IsInf(value, 1):
		return "∞"
	case math.IsInf(value, -1):
		return "-∞"
	}
	sign := ""
	if math.Signbit(value) {
		sign, value = "-", -value
	}
	// d[.ddd]e±xx: the digits and where the decimal point stands among them.
	mantissa, exponent, _ := strings.Cut(strconv.FormatFloat(value, 'e', -1, 64), "e")
	figures := []byte(strings.Replace(mantissa, ".", "", 1))
	power, _ := strconv.Atoi(exponent)
	point := power + 1
	if keep := point + digits; keep < len(figures) {
		up := keep >= 0 && figures[keep] >= '5'
		figures = figures[:max(keep, 0)]
		if up {
			i := len(figures) - 1
			for ; i >= 0 && figures[i] == '9'; i-- {
				figures[i] = '0'
			}
			if i < 0 {
				figures = append([]byte{'1'}, figures...)
				point++
			} else {
				figures[i]++
			}
		}
		if len(figures) == 0 {
			figures, point = []byte{'0'}, 1
		}
	}
	whole, fraction := "0", ""
	switch {
	case point <= 0:
		fraction = strings.Repeat("0", -point) + string(figures)
	case point >= len(figures):
		whole = string(figures) + strings.Repeat("0", point-len(figures))
	default:
		whole, fraction = string(figures[:point]), string(figures[point:])
	}
	group := ","
	if locale == "de" {
		group = "'"
	}
	for at := len(whole) - 3; at > 0; at -= 3 {
		whole = whole[:at] + group + whole[at:]
	}
	if fraction = strings.TrimRight(fraction, "0"); fraction != "" {
		return sign + whole + "." + fraction
	}
	return sign + whole
}
