package actions

import "time"

// ToLocale is toChatLocale: "en" or "de"; "" stands for no locale.
func ToLocale(locale string) string {
	panic("not ported")
}

// ToolLabel is toolLabel.
func ToolLabel(name, locale string) string {
	panic("not ported")
}

// FormatDate is formatDate of a YYYY-MM-DD day.
func FormatDate(date, locale string) string {
	panic("not ported")
}

// FormatDateTime is formatDateTime; it fails for a time zone Intl does not know.
func FormatDateTime(instant time.Time, locale, timeZone string) (string, error) {
	panic("not ported")
}

// FormatWeekday is formatWeekday; 0 is Sunday.
func FormatWeekday(day int, locale string) string {
	panic("not ported")
}

// FormatNumber is formatNumber with maximumFractionDigits.
func FormatNumber(value float64, locale string, digits int) string {
	panic("not ported")
}
