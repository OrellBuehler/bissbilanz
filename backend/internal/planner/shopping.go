package planner

import (
	"context"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

// Item is ShoppingItemView.
type Item struct {
	ID        string    `json:"id" db:"id"`
	Name      string    `json:"name" db:"name"`
	Key       string    `json:"key" db:"key"`
	Amount    *float64  `json:"amount" db:"amount"`
	Unit      *string   `json:"unit" db:"unit"`
	Count     *float64  `json:"count" db:"count"`
	Category  string    `json:"category" db:"category"`
	FromPlan  bool      `json:"fromPlan" db:"from_plan"`
	Uses      any       `json:"uses" db:"uses"`
	Checked   bool      `json:"checked" db:"checked"`
	CreatedAt time.Time `json:"createdAt" db:"created_at"`
	UpdatedAt time.Time `json:"updatedAt" db:"updated_at"`
}

// Pref is ShoppingPrefView.
type Pref struct {
	Key      string  `json:"key" db:"key"`
	Name     *string `json:"name" db:"name"`
	Category *string `json:"category" db:"category"`
	Pantry   *bool   `json:"pantry" db:"pantry"`
}

const (
	itemColumns = "id, name, key, amount, unit, count, category, from_plan, uses, checked, created_at, updated_at"
	prefColumns = "key, name, category, pantry"
)

// Shopping is what getShoppingList returns.
type Shopping struct {
	Items []Item `json:"items"`
	Prefs []Pref `json:"prefs"`
}

// ShoppingList is getShoppingList.
func ShoppingList(ctx context.Context, userID string) (*Shopping, error) {
	items, err := db.All[Item](ctx, app.DB(), db.F(
		"select "+itemColumns+" from shopping_items where user_id = ? order by created_at asc, id asc", userID))
	if err != nil {
		return nil, err
	}
	prefs, err := prefsOf(ctx, userID)
	if err != nil {
		return nil, err
	}
	return &Shopping{items, prefs}, nil
}

func prefsOf(ctx context.Context, userID string) ([]Pref, error) {
	return db.All[Pref](ctx, app.DB(), db.F(
		"select "+prefColumns+" from shopping_prefs where user_id = ? order by key asc", userID))
}

// UpsertItem is upsertShoppingItem. It returns nil when the row is another
// user's or newer.
func UpsertItem(ctx context.Context, userID string, payload any, editedAt *time.Time) (*Item, error) {
	data, invalid := zod.ParseInto[*js.Object]("shoppingItemUpsertSchema", payload)
	if invalid != nil {
		return nil, invalid
	}
	stamp := lww.Stamp(editedAt)
	values := js.NewObject("userId", userID, "name", data.Get("name"), "key", data.Get("key"),
		"amount", orNull(data, "amount"), "unit", orNull(data, "unit"), "count", orNull(data, "count"),
		"category", data.Get("category"), "fromPlan", data.Get("fromPlan"), "uses", data.Get("uses"),
		"checked", data.Get("checked"), "updatedAt", stamp)
	row := values.Clone()
	if id := text(data, "id"); id != nil && *id != "" {
		row.Set("id", *id)
	}
	row.Set("createdAt", stamp)
	return db.One[Item](ctx, app.DB(), db.InsertInto(db.ShoppingItems, row).Append(
		db.F("on conflict (id) do update set ? where ? returning "+itemColumns,
			db.UpdateSet(db.ShoppingItems, values), ownerGuard("shopping_items", userID, editedAt))))
}

// UpdateItem is updateShoppingItem. It returns nil when no row matched, or when
// a newer edit is stored.
func UpdateItem(ctx context.Context, userID, id string, payload any, editedAt *time.Time) (*Item, error) {
	data, invalid := zod.ParseInto[*js.Object]("shoppingItemUpdateSchema", payload)
	if invalid != nil {
		return nil, invalid
	}
	set := data.Clone()
	set.Set("updatedAt", lww.Stamp(editedAt))
	return db.One[Item](ctx, app.DB(), db.F("update shopping_items set ? where ? returning "+itemColumns,
		db.UpdateSet(db.ShoppingItems, set),
		db.And(db.F("shopping_items.id = ?", id), ownerGuard("shopping_items", userID, editedAt))))
}

// DeleteItem is deleteShoppingItem.
func DeleteItem(ctx context.Context, userID, id string) (bool, error) {
	n, err := db.Exec(ctx, app.DB(), db.F("delete from shopping_items where id = ? and user_id = ?", id, userID))
	return n > 0, err
}

// SetPref is setShoppingPref: it stores what the list should remember; an absent
// field keeps its value, null clears it.
func SetPref(ctx context.Context, userID string, payload any, editedAt *time.Time) (*Pref, error) {
	data, invalid := zod.ParseInto[*js.Object]("shoppingPrefSetSchema", payload)
	if invalid != nil {
		return nil, invalid
	}
	values := data.Clone()
	values.Delete("key")
	values.Set("updatedAt", lww.Stamp(editedAt))
	row := values.Clone()
	row.Set("userId", userID)
	row.Set("key", data.Get("key"))
	guard := db.Frag{}
	if cond := lww.Guard("shopping_prefs.updated_at", editedAt); !cond.Empty() {
		guard = db.F("where ?", cond)
	}
	return db.One[Pref](ctx, app.DB(), db.InsertInto(db.ShoppingPrefs, row).Append(
		db.F("on conflict (user_id, key) do update set ?", db.UpdateSet(db.ShoppingPrefs, values)),
		guard, db.Raw("returning "+prefColumns)))
}
