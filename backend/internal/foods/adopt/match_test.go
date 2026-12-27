package adopt_test

import (
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods/adopt"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/swissfoods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func TestMatch(t *testing.T) {
	vectors.Replay(t, "nameCandidates", func(args vectors.Args) (any, error) {
		var name string
		var hits []swissfoods.Hit
		args.Into(&name, &hits)
		return adopt.NameCandidates(name, hits), nil
	})
	vectors.Replay(t, "pickMatch", func(args vectors.Args) (any, error) {
		var food adopt.MatchFood
		args.Into(&food)
		var records []*db.SwissFoodsRow
		for _, value := range args.Values()[1].([]any) {
			record := value.(*js.Object)
			id, _ := record.Get("foodId").(float64)
			name, _ := record.Get("name").(string)
			generic, _ := record.Get("generic").(bool)
			records = append(records, &db.SwissFoodsRow{FoodID: int(id), Name: name, Generic: generic, Nutrients: record.Get("nutrients")})
		}
		match := adopt.PickMatch(food, records)
		if match == nil {
			return nil, nil
		}
		return match.FoodID, nil
	})
	vectors.Replay(t, "mergeNutrients", func(args vectors.Args) (any, error) {
		values := args.Values()
		record := &db.SwissFoodsRow{Nutrients: values[1]}
		return adopt.MergeNutrients(values[0].(*js.Object), record, values[2].(float64)), nil
	})
}
