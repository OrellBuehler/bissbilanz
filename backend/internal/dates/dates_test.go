package dates

import (
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func TestVectors(t *testing.T) {
	vectors.Replay(t, "shift", func(args vectors.Args) (any, error) {
		var day string
		var days int
		args.Into(&day, &days)
		return Shift(day, days), nil
	})
	vectors.Replay(t, "between", func(args vectors.Args) (any, error) {
		var start, end string
		args.Into(&start, &end)
		return Between(start, end), nil
	})
	vectors.Replay(t, "weekday", func(args vectors.Args) (any, error) {
		var day string
		args.Into(&day)
		return Weekday(day), nil
	})
	vectors.Replay(t, "valid", func(args vectors.Args) (any, error) {
		var day string
		args.Into(&day)
		if _, ok := Parse(day); !ok && form.MatchString(day) {
			// toISOString of an Invalid Date throws in the original.
			return "throws", nil
		}
		return IsValid(day), nil
	})
	vectors.Replay(t, "month", func(args vectors.Args) (any, error) {
		var year, month int
		args.Into(&year, &month)
		_, _, days := Month(year, month)
		return days, nil
	})
}
